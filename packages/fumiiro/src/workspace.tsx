import { AppShell } from "@astryxdesign/core/AppShell";
import { SideNav, SideNavItem } from "@astryxdesign/core/SideNav";
import { TopNav } from "@astryxdesign/core/TopNav";
import { useState, useEffect, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import {
  NotebookPen,
  Library,
  SlidersHorizontal,
  History,
  LogOut,
  Plus,
  ScanText,
  Sparkles,
  Copy,
} from "lucide-react";
import { Brand } from "./brand";
import { request, type Run, type Data, dateTime } from "./api";
import { Documents } from "./documents";

const pages = ["推敲", "参考文", "好みの記録", "文体設定"] as const;
const icons = [NotebookPen, Library, History, SlidersHorizontal];
type Props = {
  name: string;
  email: string;
  projects: string[];
  choose: (n: string) => void;
  create: () => void;
  busy: boolean;
  run: Run;
  notify: (s: string) => void;
  status: ReactNode;
};
function Model({ model: m }: { model: Data<"train">["model"] }) {
  return (
    <article>
      <header>
        <b>
          モデル #{m.id}　{m.pairs} ペア {m.pairs < 10 ? "・参考段階" : ""}
        </b>
        <span>{dateTime(m.trainedAt)}</span>
      </header>
      {m.validation && (
        <p>
          検証 {m.validation.total} 件中 {m.validation.correct} 件正解 ・ 同点{" "}
          {m.validation.ties} 件
        </p>
      )}
      {m.tendencies.map((t) => (
        <span className="chip" key={t.label}>
          {t.label}を{t.weight > 0 ? "増やす" : "減らす"}
        </span>
      ))}
    </article>
  );
}
export default function Workspace({
  name: project,
  email,
  projects,
  choose,
  create,
  busy,
  run,
  notify,
  status,
}: Props) {
  const [page, setPage] = useState(0);
  const [draft, write] = useState(""),
    [revision, edit] = useState(""),
    [base, remember] = useState(""),
    [reason, explain] = useState("");
  const [feedback, report] = useState(""),
    [ranking, compare] = useState(""),
    [sources, cite] = useState<string[]>([]);
  const [recorded, mark] = useState(false);
  const [instructions, guide] = useState("");
  const [profile, update] = useState<Data<"profile"> | null>(null);
  const [history, log] = useState<Data<"history">>({
    models: [],
    revisions: [],
  });
  const [docs, list] = useState<Data<"documents-list">["documents"]>([]);
  const [offset, turn] = useState(0);
  const model = profile?.model;
  const dirty = !!(
    draft ||
    revision ||
    reason ||
    instructions !== (profile?.instructions ?? "")
  );
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const leave = () =>
    !dirty || confirm("入力中の文章や未保存の方針を破棄しますか？");
  async function refresh() {
    list((await request("documents-list", { project })).documents);
  }
  async function loadProfile() {
    const data = await request("profile", { project });
    update(data);
    if (!profile || instructions === profile.instructions)
      guide(data.instructions);
  }
  async function records(start = 0) {
    log(await request("history", { project, offset: start }));
    turn(start);
  }
  useEffect(() => {
    void run(() => Promise.all([refresh(), loadProfile()]));
  }, []);
  function open(i: number) {
    void run(async () => {
      await loadProfile();
      if (i === 1) await refresh();
      if (i >= 2) await records();
      setPage(i);
    });
  }
  const stale = !!revision && base !== draft;
  const valid = !!draft.trim() && draft.length <= 16000;
  const pair =
    valid &&
    !!revision.trim() &&
    revision.length <= 16000 &&
    draft.trim() !== revision.trim() &&
    !stale;
  function reset() {
    write("");
    edit("");
    explain("");
    remember("");
    mark(false);
    compare("");
    report("");
    cite([]);
    notify("");
  }
  function generate(action: "review" | "rewrite") {
    if (
      action === "rewrite" &&
      revision &&
      !confirm("修正版を上書きしますか？")
    )
      return;
    void run(async () => {
      const r = await request(action, { project, text: draft });
      cite(r.sources);
      report(action === "review" ? r.text : "");
      if (action === "rewrite") {
        edit(r.text);
        remember(draft);
        mark(false);
        compare("");
        explain("");
      }
    });
  }
  function prefer(original: boolean) {
    void run(async () => {
      const r = await request("prefer", {
        project,
        chosen: original ? draft : revision,
        rejected: original ? revision : draft,
        reason,
      });
      mark(true);
      explain("");
      await loadProfile();
      notify(
        !r.recorded
          ? "登録済みです。"
          : r.informative
            ? "採用を記録しました。"
            : "文体の特徴が同じため、履歴にのみ記録しました。",
      );
    });
  }
  function train() {
    if (
      !confirm(
        project +
          " の最新1,000件までの採用記録から学習し、校正と比較に反映しますか？",
      )
    )
      return;
    void run(async () => {
      const r = await request("train", { project });
      await loadProfile();
      await records();
      compare("");
      notify(
        r.model.id === model?.id
          ? "学習内容に変更はありません。"
          : "学習が完了しました。",
      );
    });
  }
  const trainBar = (
    <article className="training">
      <header>
        <div>
          <b>未学習のペア　{profile?.pending ?? 0} 件</b>
          <p>
            {model
              ? "使用中のモデル #" + model.id + " ・ " + model.pairs + " ペア"
              : "まだ学習していません"}
          </p>
        </div>
        <Button
          variant="primary"
          label={model ? "再学習する" : "採用履歴から学習"}
          isDisabled={!profile?.pending}
          onClick={train}
        />
      </header>
      <p>
        文体の特徴に差があるペアから好みを学び、文体比較と校正・レビューの指示に反映します。参考文やメモは学習に含みません。
      </p>
    </article>
  );
  const [menu, setMenu] = useState(false);
  return (
    <AppShell
      variant="section"
      contentPadding={0}
      mobileNav={{ isOpen: menu, onOpenChange: setMenu }}
      sideNav={
        <SideNav
          className="rail"
          style={{ width: 214 }}
          topContent={
            <div className="rail-head">
              <small>プロジェクト</small>
              <div className="row project">
                <select
                  value={project}
                  aria-label="プロジェクト"
                  disabled={busy}
                  onChange={(e) => {
                    if (e.target.value !== project && leave())
                      choose(e.target.value);
                  }}
                >
                  {projects.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <Button
                  label="プロジェクトを追加"
                  icon={<Plus size={16} />}
                  isIconOnly
                  isDisabled={busy}
                  onClick={() => {
                    if (leave()) {
                      setMenu(false);
                      create();
                    }
                  }}
                />
              </div>
            </div>
          }
          footer={
            <div className="account">
              <small>Cloudflare Access</small>
              <p>{email}</p>
              <p>{location.hostname}</p>
              <Button
                variant="ghost"
                isIconOnly
                label="ログアウト"
                icon={<LogOut size={16} />}
                onClick={() => {
                  sessionStorage.removeItem("project:" + email);
                  location.assign("/cdn-cgi/access/logout");
                }}
              />
            </div>
          }
        >
          {pages.map((label, i) => {
            const Icon = icons[i];
            return (
              <SideNavItem
                key={label}
                label={label}
                size="sm"
                icon={<Icon size={16} />}
                isSelected={page === i}
                isDisabled={busy}
                onClick={() => {
                  setMenu(false);
                  open(i);
                }}
                endContent={
                  i === 1 || i === 2 ? (
                    <span aria-hidden="true" className="count">
                      {i === 1 ? docs.length : profile?.total}
                    </span>
                  ) : undefined
                }
              />
            );
          })}
        </SideNav>
      }
      topNav={
        <TopNav
          heading={
            <div className="crumb">
              <Brand />
              <span>{project}</span>
              <span aria-hidden="true">/</span>
              <h1>{pages[page]}</h1>
            </div>
          }
          endContent={
            <>
              {" "}
              {page === 0 && (
                <Button
                  label="次の文章へ"
                  isDisabled={busy || (!draft && !revision)}
                  onClick={() => {
                    if (confirm("原稿と修正版をクリアしますか？")) reset();
                  }}
                />
              )}
            </>
          }
        />
      }
    >
      <div className="workspace" aria-busy={busy}>
        <div className="notice">{status}</div>
        <fieldset disabled={busy}>
          {page === 0 && (
            <>
              <div className="row glance">
                <button onClick={() => open(1)}>
                  参考文　{docs.length} 件
                </button>
                <button onClick={() => open(2)}>
                  未学習　{profile?.pending ?? 0} 件
                </button>
                <button onClick={() => open(3)}>
                  文体方針　{profile?.instructions ? "設定済み" : "未設定"}
                </button>
              </div>
              {profile &&
                !docs.length &&
                !profile.total &&
                !profile.instructions && (
                  <p>
                    まずは原稿を入力して校正できます。お手本にしたい文章は「参考文」に、書き方の指示は「文体設定」に追加できます。
                  </p>
                )}
              <div className="editors">
                <article>
                  <header>
                    <b>原稿</b>
                    <span>{draft.length.toLocaleString()} / 16,000 字</span>
                  </header>
                  <TextArea
                    isLabelHidden
                    label="原稿"
                    rows={11}
                    placeholder="推敲したい文章を入力…"
                    value={draft}
                    onChange={(v) => {
                      write(v);
                      report("");
                      cite([]);
                      compare("");
                      explain("");
                      mark(false);
                    }}
                  />
                  <footer>
                    <Button
                      variant="secondary"
                      label="レビュー"
                      icon={<ScanText size={16} />}
                      isDisabled={!valid}
                      onClick={() => generate("review")}
                    />
                    <Button
                      variant="primary"
                      label="校正する"
                      icon={<Sparkles size={16} />}
                      isDisabled={!valid}
                      onClick={() => generate("rewrite")}
                    />
                  </footer>
                </article>
                <article>
                  <header>
                    <b>修正版</b>
                    <span>{revision.length.toLocaleString()} / 16,000 字</span>
                  </header>
                  <TextArea
                    isLabelHidden
                    label="修正版"
                    rows={11}
                    placeholder="校正結果を編集するか、自分の修正版を入力…"
                    value={revision}
                    onChange={(v) => {
                      if (!revision || !v) remember(draft);
                      edit(v);
                      mark(false);
                      compare("");
                    }}
                  />
                  <footer>
                    <Button
                      label="コピー"
                      icon={<Copy size={16} />}
                      isDisabled={!revision}
                      onClick={() =>
                        run(async () => {
                          await navigator.clipboard.writeText(revision);
                          notify("修正版をコピーしました。");
                        })
                      }
                    />
                    <Button
                      variant="secondary"
                      label="文体を比較"
                      isDisabled={!pair || !model}
                      onClick={() =>
                        run(async () => {
                          const {
                            ranking: [a, b],
                          } = await request("rank", {
                            project,
                            candidates: [draft, revision],
                          });
                          compare(
                            a.score === b.score
                              ? "同じ評価です。"
                              : (a.index ? "修正版" : "原稿") +
                                  "のほうが学習した好みに近いです。",
                          );
                        })
                      }
                    />
                  </footer>
                </article>
              </div>
              {(draft.length > 16000 || revision.length > 16000) && (
                <div role="alert" className="error">
                  16,000字以内に分けてください。
                </div>
              )}
              {stale && (
                <div role="alert" className="error">
                  以前の原稿の修正版です。再度校正するか、修正版を空にして入力し直してください。
                </div>
              )}
              {!!sources.length && <p>参照した文書　{sources.join("、")}</p>}
              {feedback && <article className="feedback">{feedback}</article>}
              {ranking && <article>{ranking}</article>}
              <article>
                <header>
                  <b>どちらの文体が好みですか？</b>
                  <Button
                    label={
                      recorded ? "記録済み ・ 好みの記録へ" : "好みの記録へ"
                    }
                    variant="ghost"
                    onClick={() => open(2)}
                  />
                </header>
                <p>
                  誤字や事実の訂正だけなら記録は不要です。
                  {!model && "記録を学習すると、文体を比較できます。"}
                </p>
                <div className="row">
                  <div className="grow">
                    <TextInput
                      label="採用理由"
                      isLabelHidden
                      placeholder="メモ（学習には使いません）"
                      value={reason}
                      onChange={explain}
                    />
                  </div>
                  <Button
                    label="原稿を採用"
                    isDisabled={!pair || recorded || reason.length > 500}
                    onClick={() => prefer(true)}
                  />
                  <Button
                    variant="primary"
                    label="修正版を採用"
                    isDisabled={!pair || recorded || reason.length > 500}
                    onClick={() => prefer(false)}
                  />
                </div>
                {reason.length > 500 && <p>メモは500字以内です。</p>}
              </article>
            </>
          )}
          {page === 1 && (
            <Documents
              project={project}
              docs={docs}
              refresh={refresh}
              run={run}
              notify={notify}
            />
          )}
          {page === 2 && (
            <>
              {trainBar}
              <header>
                <h2>採用記録　{profile?.total} 件</h2>
                <span>新しい順 ・ 25件ずつ表示</span>
              </header>
              {!history.revisions.length && (
                <p>
                  推敲で原稿と修正版を比較し、好みの文体を採用するとここに記録されます。
                </p>
              )}
              {history.revisions.map((r) => (
                <article key={r.id}>
                  <header>
                    <span>
                      {dateTime(r.recorded_at)} ・{" "}
                      {r.reason.startsWith("[git-reviewed]")
                        ? "Gitの修正履歴"
                        : "採用ペア"}
                    </span>
                    {r.id > (model?.lastRevision ?? 0) && (
                      <Button
                        label="取り消す"
                        variant="ghost"
                        onClick={() => {
                          if (confirm("この採用記録を削除しますか？"))
                            void run(async () => {
                              await request("undo", { project, id: r.id });
                              mark(false);
                              await loadProfile();
                              await records(
                                history.revisions.length === 1
                                  ? Math.max(0, offset - 25)
                                  : offset,
                              );
                              notify("記録を取り消しました。");
                            });
                        }}
                      />
                    )}
                  </header>
                  <p>
                    <b>採用</b>　{r.chosen}
                  </p>
                  <p>不採用　{r.rejected}</p>
                  {r.reason && <p>メモ　{r.reason}</p>}
                </article>
              ))}
              <footer>
                <Button
                  label="前へ"
                  isDisabled={!offset}
                  onClick={() => run(() => records(offset - 25))}
                />
                <Button
                  label="次へ"
                  isDisabled={offset + 25 >= (profile?.total ?? 0)}
                  onClick={() => run(() => records(offset + 25))}
                />
              </footer>
            </>
          )}
          {page === 3 && (
            <>
              <article>
                <TextArea
                  label="文体方針"
                  description="校正やレビューに毎回渡す指示です。例：結論を先に書き、です・ます調で統一する。"
                  value={instructions}
                  rows={5}
                  onChange={guide}
                />
                <footer>
                  <span>{instructions.length} / 2,000 字</span>
                  <Button
                    label="方針を保存"
                    variant="primary"
                    isDisabled={
                      instructions.length > 2000 ||
                      instructions === profile?.instructions
                    }
                    onClick={() =>
                      run(async () => {
                        await request("configure", { project, instructions });
                        await loadProfile();
                        notify("方針を保存しました。");
                      })
                    }
                  />
                </footer>
              </article>
              {trainBar}
              <h2>学習履歴</h2>
              {history.models.length ? (
                history.models.map((m) => <Model key={m.id} model={m} />)
              ) : (
                <p>学習履歴はありません。</p>
              )}
            </>
          )}
        </fieldset>
      </div>
    </AppShell>
  );
}
