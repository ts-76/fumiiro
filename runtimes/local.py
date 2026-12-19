"""Single-project, loopback-only controller for the Arkor SDK and Studio."""

import argparse
import fcntl
import json
import os
import secrets
import signal
import sqlite3
import subprocess
import sys
import threading
import uuid
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from mlx_models import MLX_MODELS

HERE = Path(__file__).resolve().parent
CLI = HERE.parent / "packages/arkor/dist/bin.mjs"


def now():
    return datetime.now(UTC).isoformat()


class Jobs:
    def __init__(self, root, worker=HERE / "worker.py"):
        self.root = root.resolve()
        self.worker = worker
        self.directory = self.root / ".arkor/local"
        self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.lock = (self.directory / "lock").open("a")
        fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        self.db = sqlite3.connect(
            self.directory / "history.sqlite", check_same_thread=False
        )
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, body TEXT);
            CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, job TEXT, body TEXT);
            CREATE INDEX IF NOT EXISTS by_job ON events(job,id);
        """)
        self.changed = threading.Condition()
        self.active = None
        self.stopping = False
        self.closing = False
        for job in self.jobs():
            if job["status"] == "running":
                self.finish(job, "failed", error="Controller was interrupted")

    def jobs(self):
        with self.changed:
            return [
                json.loads(row[0])
                for row in self.db.execute("SELECT body FROM jobs ORDER BY rowid DESC")
            ]

    def record(self, job, kind, **fields):
        event = dict(type=kind, timestamp=now(), jobId=job["id"], **fields)
        with self.changed, self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO jobs VALUES(?,?)", (job["id"], json.dumps(job))
            )
            self.db.execute(
                "INSERT INTO events(job,body) VALUES(?,?)",
                (job["id"], json.dumps(event, allow_nan=False)),
            )
            self.changed.notify_all()

    def finish(self, job, status, **fields):
        job.update(status=status, completedAt=now(), error=fields.get("error"))
        self.record(job, "training." + status, **fields)

    def worker_for(self, config):
        return HERE / "mlx_worker.py" if config.get("runtime") == "mlx" else self.worker

    def submit(self, name, config):
        source = config.get("datasetSource", {})
        if source.get("type") != "local":
            raise ValueError("Use a local JSONL dataset in this project")
        path = (self.root / source["path"]).resolve()
        if (
            not path.is_relative_to(self.root)
            or path.suffix != ".jsonl"
            or not path.is_file()
        ):
            raise ValueError("Expected an in-project .jsonl file")
        if config.get("datasetFormat", {"type": "chatml"}) != {"type": "chatml"}:
            raise ValueError("Only ChatML is supported")
        allowed = {
            "model",
            "datasetSource",
            "datasetFormat",
            "loraR",
            "loraAlpha",
            "maxLength",
            "loadIn4bit",
            "dryRun",
            "maxSteps",
            "learningRate",
            "batchSize",
            "lrSchedulerType",
            "weightDecay",
            "warmupSteps",
            "trainOnResponsesOnly",
        }
        if config.get("runtime") == "mlx":
            if config["model"] not in MLX_MODELS or config.get("loadIn4bit") is False:
                raise ValueError("MLX requires a supported 4-bit model")
            allowed.update({"runtime", "numLayers", "gradientCheckpointing"})
            depth = MLX_MODELS[config["model"]][1]
            if not 1 <= config.get("numLayers", 4) <= depth:
                raise ValueError(f"Expected 1 to {depth} MLX layers")
        elif config["model"] not in ("local:tiny", "unsloth/gemma-4-E4B-it"):
            raise ValueError("Unsupported local model")
        unsupported = set(config) - allowed
        if unsupported or config.get("batchSize", 1) != 1:
            raise ValueError(
                f"Expected batchSize=1 and supported options. Unsupported: {sorted(unsupported)}"
            )
        if config["model"] == "local:tiny" and config.get("loadIn4bit"):
            raise ValueError("The CPU fixture does not support quantization")
        with self.changed:
            if self.closing or self.active:
                raise RuntimeError("Local worker is busy")
            job_id = uuid.uuid4().hex
            output = self.directory / job_id
            output.mkdir()
            # Never persist a signed URL, token or raw dataset in job history.
            config = {
                **config,
                "datasetSource": {
                    "type": "local",
                    "path": str(path.relative_to(self.root)),
                },
                "local": True,
            }
            job = {
                "id": job_id,
                "name": name,
                "orgId": "local",
                "projectId": "local",
                "createdAt": now(),
                "startedAt": now(),
                "status": "running",
                "config": config,
            }
            (output / "config.json").write_text(json.dumps(config))
            with (output / "worker.log").open("w") as log:
                child = subprocess.Popen(
                    [sys.executable, "-u", str(self.worker_for(config)), str(output)],
                    cwd=self.root,
                    stdout=subprocess.PIPE,
                    stderr=log,
                    text=True,
                )
            self.active = (job_id, child)
            self.stopping = False
            self.record(job, "training.started")
            threading.Thread(
                target=self.monitor, args=(job, child, output), daemon=True
            ).start()
            return job.copy()

    def monitor(self, job, child, output):
        try:
            with child.stdout:
                for line in child.stdout:
                    if line.startswith("ARKOR "):
                        self.record(job, "training.log", **json.loads(line[6:]))
        except (ValueError, TypeError):
            child.kill()
        code = child.wait()
        with self.changed:
            self.active = None
            if self.stopping:
                self.finish(job, "cancelled")
            elif (
                code
                or not (
                    output
                    / "adapter"
                    / (
                        "adapters.safetensors"
                        if job["config"].get("runtime") == "mlx"
                        else "adapter_model.safetensors"
                    )
                ).is_file()
            ):
                self.finish(
                    job,
                    "failed",
                    error=f"Training failed. See .arkor/local/{job['id']}/worker.log",
                )
            else:
                self.finish(
                    job, "completed", artifacts=[{"path": str(output / "adapter")}]
                )

    def cancel(self, job_id):
        with self.changed:
            if not self.active or self.active[0] != job_id:
                raise RuntimeError("Job is not running")
            self.stopping = True
            child = self.active[1]
            child.terminate()
        try:
            child.wait(timeout=5)
        except subprocess.TimeoutExpired:
            child.kill()

    def close(self):
        with self.changed:
            self.closing = True
            if self.active:
                self.cancel(self.active[0])
                self.changed.wait_for(lambda: self.active is None)
            self.db.close()
            self.lock.close()

    def events(self, job_id, after):
        cursor = after
        while True:
            with self.changed:
                if self.closing:
                    return
                rows = self.db.execute(
                    "SELECT id,body FROM events WHERE job=? AND id>? ORDER BY id",
                    (job_id, cursor),
                ).fetchall()
                if not rows:
                    if not self.active or self.active[0] != job_id:
                        break
                    if self.changed.wait(10):
                        continue
            if not rows:
                yield b"event: ping\ndata: {}\n\n"
            for cursor, body in rows:
                kind = json.loads(body)["type"]
                yield f"id: {cursor}\nevent: {kind}\ndata: {body}\n\n".encode()
        yield b"event: end\ndata: {}\n\n"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, body, status=200):
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def request_body(self):
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= 2_000_000:
            raise ValueError("Invalid payload size")
        return json.loads(self.rfile.read(size))

    def chat(self, body):
        jobs = self.server.jobs
        target = self.server.adapter or body.get("adapter", {}).get("jobId")
        if not isinstance(body.get("messages"), list) or not body["messages"]:
            raise ValueError("Expected a non-empty messages list")
        if (
            not isinstance(body.get("max_tokens", 128), int)
            or body.get("max_tokens", 128) < 1
        ):
            raise ValueError("Expected positive max_tokens")
        with jobs.changed:
            if jobs.closing or jobs.active:
                raise RuntimeError("Local worker is busy")
            job = next(
                (
                    j
                    for j in jobs.jobs()
                    if j["status"] == "completed"
                    and (
                        j["id"] == target
                        if target
                        else j["config"]["model"] == body.get("baseModel")
                    )
                ),
                None,
            )
            if not job:
                raise ValueError("No matching completed job")
            output = jobs.directory / job["id"]
            with (output / "inference.log").open("a") as log:
                child = subprocess.Popen(
                    [
                        sys.executable,
                        str(jobs.worker_for(job["config"])),
                        str(output),
                        "adapter" if target else "base",
                    ],
                    cwd=jobs.root,
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    stderr=log,
                    text=True,
                )
            jobs.active = ("inference", child)
        try:
            result, _ = child.communicate(json.dumps(body), timeout=300)
            if child.returncode:
                raise RuntimeError("Inference failed. See inference.log")
            text = json.loads(result)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
            raise RuntimeError("Inference timed out") from None
        finally:
            with jobs.changed:
                jobs.active = None
                jobs.changed.notify_all()
        if body.get("stream"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            data = json.dumps({"choices": [{"delta": {"content": text}}]})
            self.wfile.write(f"data: {data}\n\ndata: [DONE]\n\n".encode())
        else:
            self.reply(
                {
                    "id": "chatcmpl-" + uuid.uuid4().hex,
                    "object": "chat.completion",
                    "model": body.get("model", "local"),
                    "choices": [
                        {
                            "index": 0,
                            "message": {"role": "assistant", "content": text},
                            "finish_reason": "stop",
                        }
                    ],
                }
            )

    def dispatch(self):
        if not secrets.compare_digest(
            self.headers.get("Authorization", "").encode(),
            ("Bearer " + self.server.token).encode(),
        ):
            return self.reply({"error": "Unauthorized"}, 401)
        path = urlsplit(self.path).path
        if self.server.adapter and path != "/v1/chat/completions":
            return self.reply({"error": "Inference only"}, 404)
        jobs = self.server.jobs
        try:
            if self.command == "GET":
                if path == "/v1/me":
                    return self.reply(
                        {
                            "user": {"id": "local", "email": None},
                            "orgs": [{"id": "local", "name": "Local", "slug": "local"}],
                        }
                    )
                if path == "/v1/endpoints":
                    return self.reply({"deployments": []})
                if path == "/v1/jobs":
                    return self.reply({"jobs": jobs.jobs()})
                for job in jobs.jobs():
                    if path == "/v1/jobs/" + job["id"]:
                        return self.reply({"job": job})
                    if path == f"/v1/jobs/{job['id']}/events/stream":
                        cursor = int(self.headers.get("Last-Event-ID", "0"))
                        self.send_response(200)
                        self.send_header("Content-Type", "text/event-stream")
                        self.end_headers()
                        for frame in jobs.events(job["id"], cursor):
                            self.wfile.write(frame)
                        return
            elif path == "/v1/jobs":
                body = self.request_body()
                return self.reply({"job": jobs.submit(body["name"], body["config"])})
            elif path.startswith("/v1/jobs/") and path.endswith("/cancel"):
                jobs.cancel(path.split("/")[3])
                return self.reply({})
            elif path in ("/v1/inference/chat", "/v1/chat/completions"):
                return self.chat(self.request_body())
            self.reply({"error": "Unsupported local route"}, 404)
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            self.reply({"error": str(exc)}, 400)
        except RuntimeError as exc:
            self.reply({"error": str(exc)}, 409)

    do_GET = do_POST = dispatch


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["dev", "train", "serve"])
    parser.add_argument("--port", type=int, default=4000)
    parser.add_argument("--adapter", help="Completed local job ID for serve")
    args = parser.parse_args()
    if args.command == "serve" and not (
        args.adapter and os.getenv("ARKOR_INFERENCE_API_KEY")
    ):
        parser.error("serve needs --adapter JOB_ID and ARKOR_INFERENCE_API_KEY")
    os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    jobs = Jobs(Path.cwd())
    with ThreadingHTTPServer(
        ("127.0.0.1", args.port if args.command == "serve" else 0), Handler
    ) as server:
        server.jobs = jobs
        server.adapter = None
        if args.command == "serve":
            if not any(
                j["id"] == args.adapter and j["status"] == "completed"
                for j in jobs.jobs()
            ):
                parser.error("No completed job with that ID")
            server.adapter = args.adapter
            server.token = os.environ["ARKOR_INFERENCE_API_KEY"]
            print(f"Serving http://127.0.0.1:{server.server_port}/v1", flush=True)
            signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
            try:
                server.serve_forever()
            finally:
                jobs.close()
            return 0
        server.token = secrets.token_urlsafe(32)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        env = dict(
            os.environ,
            ARKOR_LOCAL_TOKEN=server.token,
            ARKOR_TELEMETRY_DISABLED="1",
            ARKOR_CLOUD_API_URL=f"http://127.0.0.1:{server.server_port}",
        )
        cmd = (
            ["dev", "--port", str(args.port)]
            if args.command == "dev"
            else ["start", "src/arkor/index.ts"]
        )
        child = subprocess.Popen(["node", str(CLI), *cmd], env=env)
        signal.signal(signal.SIGTERM, lambda *_: child.terminate())
        try:
            return child.wait()
        except KeyboardInterrupt:
            return 130
        finally:
            if child.poll() is None:
                child.terminate()
                child.wait()
            server.shutdown()
            jobs.close()


if __name__ == "__main__":
    sys.exit(main())
