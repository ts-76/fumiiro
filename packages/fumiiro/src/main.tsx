import { Folder, ArrowUpRight, Plus } from "lucide-react";
import { createRoot } from "react-dom/client";
import { useState, useRef, lazy, Suspense } from "react";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-neutral/theme.css";
import "@astryxdesign/theme-neutral/fonts.css";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { Theme } from "@astryxdesign/core/theme";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useEffect } from "react";
import { request, type Run } from "./api";
import { Brand } from "./brand";
import "./studio.css";
const Workspace = lazy(() => import("./workspace"));
function Studio() {
  const [email, identify] = useState("");
  const [projects, setProjects] = useState<string[]>([]);
  const [project, select] = useState("");
  const [newName, rename] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState("");
  const [error, fail] = useState("");
  const pending = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const run: Run = async (job) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    fail("");
    notify("");
    try {
      await job();
    } catch (e) {
      fail(e instanceof Error ? e.message : "通信に失敗しました。");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  function choose(name: string, user = email) {
    sessionStorage.setItem("project:" + user, name);
    select(name);
    notify("");
    fail("");
  }
  function connect() {
    void run(async () => {
      const { email: user } = await request("session", {});
      const { projects: list } = await request("projects", {});
      const last = sessionStorage.getItem("project:" + user);
      setProjects(list);
      identify(user);
      if (last && list.includes(last)) choose(last, user);
      else if (list.length === 1) choose(list[0], user);
    });
  }
  useEffect(connect, []);
  const status = error ? (
    <div role="alert" className="error">
      {error}{" "}
      <a href="/" target="_blank" rel="noreferrer">
        別タブで再ログイン
      </a>
    </div>
  ) : (
    <div role="status" className="status">
      {busy ? "処理中…" : message}
    </div>
  );
  function create() {
    rename("");
    fail("");
    dialog.current?.showModal();
  }
  return (
    <>
      {project ? (
        <Suspense fallback={<p>読み込み中…</p>}>
          <Workspace
            key={project}
            name={project}
            email={email}
            projects={projects}
            choose={choose}
            create={create}
            run={run}
            busy={busy}
            notify={notify}
            status={status}
          />
        </Suspense>
      ) : (
        <main className="welcome">
          <section className="chooser">
            <Brand />
            {!email ? (
              <>
                <h2>接続を確認しています</h2>
                {!busy && <Button label="再試行" onClick={connect} />}
              </>
            ) : (
              <>
                <h2>
                  {projects.length
                    ? "プロジェクトを選択"
                    : "最初のプロジェクトを作成"}
                </h2>
                {projects.map((n) => (
                  <Button
                    variant="secondary"
                    icon={<Folder size={16} />}
                    endContent={<ArrowUpRight size={15} />}
                    key={n}
                    width="100%"
                    label={n}
                    onClick={() => choose(n)}
                  />
                ))}
                <Button
                  label="プロジェクトを作成"
                  icon={<Plus size={16} />}
                  variant="primary"
                  onClick={create}
                  width="100%"
                />
                <p>{email}</p>
              </>
            )}
            {status}
          </section>
        </main>
      )}
      <dialog ref={dialog} aria-labelledby="new-title" onClose={() => fail("")}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const name = newName.trim();
            void run(async () => {
              await request("create", { project: name });
              setProjects((old) => [...old, name]);
              choose(name);
              dialog.current?.close();
            });
          }}
        >
          <h2 id="new-title">プロジェクトを作成</h2>
          <TextInput
            label="プロジェクト名"
            description="半角英数字、ハイフン、下線で64文字以内"
            value={newName}
            onChange={rename}
          />
          {error && <div className="error">{error}</div>}
          <footer>
            <Button
              label="キャンセル"
              onClick={() => dialog.current?.close()}
              isDisabled={busy}
            />
            <Button
              type="submit"
              label="作成"
              variant="primary"
              isDisabled={busy || !/^[a-zA-Z0-9_-]{1,64}$/.test(newName.trim())}
            />
          </footer>
        </form>
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <Theme theme={neutralTheme} mode="light">
    <Studio />
  </Theme>,
);
