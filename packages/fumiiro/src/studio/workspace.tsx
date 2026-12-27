import { useCallback, useEffect, useState, type RefObject } from "react";
import { Button } from "@astryxdesign/core/Button";
import {
  Copy,
  ArrowUpRight,
  FileText,
  Layers,
  History,
  Clock,
} from "lucide-react";
import { request, dateTime } from "./api";
import { Policies } from "./policies";

export function Guide() {
  const [message, setMessage] = useState("");
  const commands = [
    "npm install -g fumiiro",
    "fumiiro login " + location.origin,
    "fumiiro init --project my-writing --folder docs",
    "fumiiro sync --dry-run",
    "fumiiro sync",
  ];
  return (
    <article className="guide">
      <h2>CLIでプロジェクトを追加</h2>
      <p>
        Node.js 24 以上と cloudflared
        を用意し、対象リポジトリのルートで実行します。my-writing
        はプロジェクト名、docs は原稿のフォルダーに置き換えてください。
      </p>
      {commands.map((cmd) => (
        <div className="command" key={cmd}>
          <code>{cmd}</code>
          <Button
            label={cmd + " をコピー"}
            variant="ghost"
            isIconOnly
            icon={<Copy size={15} />}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(cmd);
                setMessage(cmd + " をコピーしました");
              } catch {
                setMessage("コマンドを選択してコピーしてください。");
              }
            }}
          />
        </div>
      ))}
      <p role="status">{message}</p>
      <p>
        init はローカルに fumiiro.jsonc
        を作成します。設定済みの場合は省略してください。公開フラグを使わない場合は、初期設定の公開済み限定の質問に
        n と答えます。
      </p>
      <p>
        送信先と対象ファイルを確認し、初回の同期が完了したら一覧を更新してください。
      </p>
      <Button
        label="プロジェクト一覧を更新"
        onClick={() => location.reload()}
      />
    </article>
  );
}
export function useLoad<T>(load: () => Promise<T>) {
  const [data, set] = useState<T>();
  const [error, fail] = useState("");
  useEffect(() => {
    let active = true;
    set(undefined);
    fail("");
    void load().then(
      (v) => {
        if (active) set(v);
      },
      (e) => {
        if (active) fail(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, [load]);
  return {
    data,
    waiting: error ? (
      <p role="alert">
        {error} <a href="/">再読み込み</a>
      </p>
    ) : (
      <p role="status">読み込み中…</p>
    ),
  };
}
const count = (n: number) => n.toLocaleString("ja-JP");
function Overview({
  project,
  open,
}: {
  project: string;
  open: (n: number) => void;
}) {
  const { data, waiting } = useLoad(
    useCallback(
      () =>
        Promise.all([
          request("overview", {}),
          request("report", { project }),
          request("profile", { project }),
          request("documents-list", { project }),
        ]),
      [project],
    ),
  );
  if (!data) return waiting;
  const [info, { origins, outcomes, comparison }, profile, { documents }] =
    data;
  const top = [...documents].sort((a, b) => b.chunks - a.chunks).slice(0, 6);
  const total = documents.reduce((n, d) => n + d.chunks, 0);
  const m = profile.model;
  const stats = [
    [FileText, "参考文書", documents.length],
    [Layers, "検索対象のベクトル", total],
    [History, "採用記録", profile.total],
    [Clock, "未学習のペア", profile.pending],
  ] as const;
  return (
    <>
      <section className="stats">
        {stats.map(([Icon, label, value]) => (
          <article key={label}>
            <small>
              <Icon size={15} />
              {label}
            </small>
            <strong>{count(value)}</strong>
          </article>
        ))}
      </section>
      <section className="panels">
        <article>
          <header>
            <h2>Vectorize</h2>
            <Button
              label="参考文書一覧"
              variant="ghost"
              onClick={() => open(1)}
            />
          </header>
          <p>文書別の検索対象ベクトル数（上位6件）</p>
          {top.length ? (
            <ol>
              {top.map((d) => (
                <li key={d.id}>
                  <span>{d.source}</span>
                  <b>{count(d.chunks)}</b>
                  <meter
                    aria-label={d.source}
                    min={0}
                    max={top[0].chunks}
                    value={d.chunks}
                  />
                </li>
              ))}
            </ol>
          ) : (
            <p>検索対象の文書はありません。</p>
          )}
          <footer>
            インデックス全体（修正例・旧版・他プロジェクトを含む）
            <b>{info.vectors === null ? "取得不可" : count(info.vectors)}</b>
          </footer>
        </article>
        <article>
          <h2>使用モデル</h2>
          <dl>
            <dt>校正・レビュー · Workers AI</dt>
            <dd>{info.generation ?? "未設定"}</dd>
            <dt>埋め込み · Workers AI</dt>
            <dd>{info.embedding ?? "未設定"}</dd>
            {info.judge && (
              <>
                <dt>文章評価</dt>
                <dd>{info.judge}</dd>
              </>
            )}
            {info.classifier && (
              <>
                <dt>修正意図の分類</dt>
                <dd>{info.classifier}</dd>
              </>
            )}
            <dt>文体の好み</dt>
            <dd>
              {m
                ? "モデル #" + m.id + " · " + count(m.pairs) + " ペア"
                : "未学習"}
            </dd>
            {m && (
              <>
                <dt>最終学習</dt>
                <dd>{dateTime(m.trainedAt)}</dd>
              </>
            )}
          </dl>
          <footer>
            <a
              href="https://dash.cloudflare.com/?to=/:account/billing"
              target="_blank"
              rel="noreferrer"
            >
              Cloudflareで利用料金を確認 <ArrowUpRight size={14} />
            </a>
          </footer>
        </article>
      </section>
      {profile.analyzed !== undefined && (
        <article>
          <h2>修正意図の分類</h2>
          <p>
            分類済み {profile.analyzed} 件 ／ 文体の見本 {profile.examples} 件
            ／ 要確認 {profile.uncertain} 件
          </p>
        </article>
      )}
      {origins.length > 0 && (
        <article>
          <h2>選好データの内訳</h2>
          <p>
            {origins
              .map((r) => originName(r.origin) + " " + r.total + " 件")
              .join(" ／ ")}
          </p>
          <p>
            {comparison.available ? (
              <>
                直近 {comparison.total} 件の選択と一致 ／ 合成のみ{" "}
                {comparison.syntheticOnly.correct} 件 ／ 本人の選択を追加{" "}
                {comparison.withHuman.correct} 件
              </>
            ) : (
              <>比較用データ不足（有効な本人の選択 {comparison.human} 件）</>
            )}
          </p>
        </article>
      )}
      {outcomes.length > 0 && (
        <article>
          <h2>原稿の採否</h2>
          {outcomes.map((r) => (
            <p key={JSON.stringify([r.month, r.purpose, r.variant, r.skills])}>
              {r.month} · {r.purpose} ／ {r.variant}
              {r.skills.length > 0 && " + " + r.skills.join(" + ")}
              <br />
              そのまま採用 {r.accepted} 件（{Math.round(r.unchangedRate * 100)}
              %） ／ 修正して採用 {r.edited} 件 ／ 不採用 {r.rejected} 件
            </p>
          ))}
        </article>
      )}
      {profile.instructions && (
        <article>
          <header>
            <h2>文体方針</h2>
            <Button label="編集" variant="ghost" onClick={() => open(3)} />
          </header>
          <pre>{profile.instructions}</pre>
        </article>
      )}
    </>
  );
}
function Body({ project, id }: { project: string; id: string }) {
  const { data, waiting } = useLoad(
    useCallback(() => request("document", { project, id }), [project, id]),
  );
  return data ? <pre>{data.body}</pre> : waiting;
}
function Documents({ project }: { project: string }) {
  const { data, waiting } = useLoad(
    useCallback(() => request("documents-list", { project }), [project]),
  );
  const [selected, select] = useState("");
  if (!data) return waiting;
  return (
    <article>
      <h2>参考文書 · {count(data.documents.length)} 件</h2>
      {data.documents.map((d) => (
        <details key={d.id} open={selected === d.id}>
          <summary
            onClick={(e) => {
              e.preventDefault();
              select(selected === d.id ? "" : d.id);
            }}
          >
            {d.source}
            <small>
              {count(d.chunks)} ベクトル · {dateTime(d.indexed_at)}
            </small>
          </summary>
          {selected === d.id && <Body project={project} id={d.id} />}
        </details>
      ))}
    </article>
  );
}
function Records({ project }: { project: string }) {
  const [offset, change] = useState(0);
  const { data, waiting } = useLoad(
    useCallback(
      () =>
        Promise.all([
          request("history", { project, offset }),
          request("profile", { project }),
        ]),
      [project, offset],
    ),
  );
  if (!data) return waiting;
  const [{ revisions }, profile] = data;
  return (
    <article>
      <h2>採用履歴 · {count(profile.total)} 件</h2>
      {revisions.map((r) => (
        <details key={r.id}>
          <summary>
            {r.chosen.slice(0, 60)}
            <small>
              {originName(r.origin)} · {dateTime(r.recorded_at)}
            </small>
          </summary>
          <p>
            #{r.id} ·{" "}
            {r.disposition
              ? { style: "文体の見本", review: "要確認", exclude: "対象外" }[
                  r.disposition
                ]
              : "未分類"}
          </p>
          <h3>採用</h3>
          <pre>{r.chosen}</pre>
          <h3>不採用</h3>
          <pre>{r.rejected}</pre>
          {r.reason && <p>{r.reason}</p>}
        </details>
      ))}
      {profile.total > 25 && (
        <footer>
          <Button
            label="前へ"
            isDisabled={!offset}
            onClick={() => change(offset - 25)}
          />
          <span>
            {offset + 1}–{offset + revisions.length}
          </span>
          <Button
            label="次へ"
            isDisabled={offset + 25 >= profile.total}
            onClick={() => change(offset + 25)}
          />
        </footer>
      )}
    </article>
  );
}
export function Workspace({
  project,
  page,
  open,
  unsaved,
}: {
  project: string;
  page: number;
  open: (n: number) => void;
  unsaved: RefObject<boolean>;
}) {
  if (page === 1) return <Documents project={project} />;
  if (page === 2) return <Records project={project} />;
  if (page === 3) return <Policies project={project} unsaved={unsaved} />;
  return <Overview project={project} open={open} />;
}

function originName(key: string) {
  const labels: Record<string, string> = {
    git: "Git 承認済み",
    manual: "手動登録",
    synthetic: "合成",
  };
  return labels[key] ?? "出所不明";
}
