import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import contextmanager
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from local import HERE, Jobs


class ControllerTest(unittest.TestCase):
    def test_cancel_replay_isolation_and_restart(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            worker = root / "sleep.py"
            worker.write_text("import time; time.sleep(60)")
            (root / "train.jsonl").touch()
            jobs = Jobs(root, worker)
            config = {
                "model": "local:tiny",
                "datasetSource": {"type": "local", "path": "train.jsonl"},
            }
            try:
                with self.assertRaises(ValueError):
                    jobs.submit(
                        "bad", {"datasetSource": {"type": "blob", "url": "private"}}
                    )
                with self.assertRaises(ValueError):
                    jobs.submit(
                        "bad",
                        {
                            "datasetSource": {
                                "type": "local",
                                "path": "../outside.jsonl",
                            }
                        },
                    )
                job = jobs.submit("demo", config)
                with self.assertRaises(RuntimeError):
                    jobs.submit("duplicate", config)
                jobs.cancel(job["id"])
                frames = list(jobs.events(job["id"], 0))
                self.assertIn(b"training.started", frames[0])
                self.assertIn(b"training.cancelled", frames[1])
                self.assertEqual(list(jobs.events(job["id"], 1)), frames[1:])
            finally:
                jobs.close()
            reopened = Jobs(root)
            try:
                self.assertEqual(reopened.jobs()[0]["status"], "cancelled")
            finally:
                reopened.close()


@contextmanager
def launch(project, command, *args, **env):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    process = subprocess.Popen(
        [sys.executable, str(HERE / "local.py"), command, "--port", str(port), *args],
        cwd=project,
        env={**os.environ, **env},
    )
    url = f"http://127.0.0.1:{port}"
    try:
        for _ in range(100):
            if process.poll() is not None:
                raise RuntimeError("Server exited")
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=1):
                    break
            except OSError:
                time.sleep(0.1)
        yield url
    finally:
        process.terminate()
        process.wait(timeout=10)


class StudioTest(unittest.TestCase):
    def test_training_and_inference(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            sample = HERE.parent / "examples/local"
            shutil.copytree(sample / "src", root / "src")
            shutil.copy(sample / "train.jsonl", root)
            (root / "node_modules").symlink_to(sample / "node_modules")
            with launch(root, "dev") as url:
                with urlopen(url, timeout=10) as response:
                    token = re.search(
                        'name="arkor-studio-token" content="([^"]+)"',
                        response.read().decode(),
                    )[1]

                def api(path, body=None):
                    req = Request(
                        url + "/api/" + path,
                        data=json.dumps(body).encode() if body is not None else None,
                        headers={
                            "x-arkor-studio-token": token,
                            "Content-Type": "application/json",
                        },
                    )
                    with urlopen(req, timeout=100) as response:
                        return response.read()

                with self.assertRaises(HTTPError) as err:
                    urlopen(url + "/api/jobs", timeout=3)
                self.assertEqual(err.exception.code, 403)
                self.assertEqual(json.loads(api("credentials"))["mode"], "local")
                self.assertEqual(
                    json.loads(api("manifest"))["trainer"]["name"], "offline-smoke"
                )
                result = api("train", {})
                self.assertIn(b"status=completed", result, result)
                job = json.loads(api("jobs"))["jobs"][0]
                events = api(f"jobs/{job['id']}/events")
                self.assertEqual(events.count(b"event: training.log"), 2)
                self.assertIn(b"training.completed", events)
                # A LoRA B matrix starts at zero. Check that optimization changed it.
                from safetensors.numpy import load_file

                weights = load_file(
                    root
                    / ".arkor/local"
                    / job["id"]
                    / "adapter/adapter_model.safetensors"
                )
                self.assertTrue(
                    any(v.any() for k, v in weights.items() if "lora_B" in k)
                )
                messages = [{"role": "user", "content": "Hello"}]
                self.assertIn(
                    b"[DONE]",
                    api(
                        "inference/chat",
                        {
                            "adapter": {"jobId": job["id"]},
                            "messages": messages,
                            "stream": True,
                            "max_tokens": 5,
                        },
                    ),
                )
            key = secrets.token_hex(16)
            with launch(
                root, "serve", "--adapter", job["id"], ARKOR_INFERENCE_API_KEY=key
            ) as url:
                req = Request(
                    url + "/v1/chat/completions",
                    data=json.dumps(
                        {
                            "model": "article-writer",
                            "messages": messages,
                            "max_tokens": 5,
                        }
                    ).encode(),
                    headers={"Content-Type": "application/json"},
                )
                with self.assertRaises(HTTPError) as err:
                    urlopen(req, timeout=5)
                self.assertEqual(err.exception.code, 401)
                req.add_header("Authorization", "Bearer " + key)
                with urlopen(req, timeout=90) as response:
                    self.assertTrue(
                        json.load(response)["choices"][0]["message"]["content"]
                    )


if __name__ == "__main__":
    unittest.main()
