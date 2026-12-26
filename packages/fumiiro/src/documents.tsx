import { useState, useRef } from "react";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { FilePlus2, Search } from "lucide-react";
import { request, type Data, type Run, dateTime } from "./api";
import { documentId } from "../document-id.mjs";
type Docs = Data<"documents-list">["documents"];
type Upload = { source: string; title: string; body: string; id: string };
export function Documents({
  project,
  docs,
  refresh,
  run,
  notify,
}: {
  project: string;
  docs: Docs;
  refresh: () => Promise<unknown>;
  run: Run;
  notify: (s: string) => void;
}) {
  const [query, search] = useState("");
  const [examples, show] = useState<Data<"search">["examples"] | null>(null);
  const [preview, read] = useState<Data<"document"> | null>(null);
  const [files, select] = useState<Upload[]>([]);
  const [replace, reset] = useState(false);
  const [progress, report] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const ids = docs.map((d) => d.id);
  const existing = new Map(docs.map((d) => [d.source, d.id]));
  const incoming = new Map(files.map((f) => [f.source, f.id]));
  const keep = docs.filter((d) => !incoming.has(d.source));
  const adds = files.filter((f) => !existing.has(f.source));
  const updates = files.filter(
    (f) => existing.has(f.source) && existing.get(f.source) !== f.id,
  );
  const same = files.filter((f) => existing.get(f.source) === f.id);
  const excluded = replace ? keep : [];
  function clear() {
    select([]);
    reset(false);
    if (field.current) field.current.value = "";
  }
  async function prepare(items: File[]) {
    select([]);
    reset(false);
    if (!items.length) return;
    if (
      items.length > 1000 ||
      new Set(items.map((i) => i.name)).size !== items.length
    )
      throw Error("名前の異なるファイルを1〜1000件選んでください。");
    const next: Upload[] = [];
    for (const file of items) {
      const source = file.name;
      if (file.size > 600000 || source.length > 300 || !source.trim())
        throw Error(source + "：600 KB以内、ファイル名は300文字以内です。");
      let body: string;
      try {
        body = new TextDecoder("utf-8", { fatal: true }).decode(
          await file.arrayBuffer(),
        );
      } catch {
        throw Error(source + "：UTF-8形式で保存してください。");
      }
      if (!body.trim() || body.includes("\0") || body.length > 150000)
        throw Error(
          source + "：本文は1〜150,000文字のテキストにしてください。",
        );
      const title = body.match(/^#\s+(.+)$/m)?.[1].slice(0, 500) || source;
      next.push({
        source,
        title,
        body,
        id: await documentId({ project, source, title, body }),
      });
    }
    select(next);
  }
  async function apply(next: string[]) {
    await request("activate", { project, ids: next, expected: ids });
    clear();
    show(null);
    read(null);
    await refresh();
  }
  async function sync() {
    const next = replace ? [] : keep.map((d) => d.id);
    if (next.length + files.length > 1000)
      throw Error("検索対象は1,000件までです。");
    const changed = [...adds, ...updates];
    if (
      !confirm(
        project +
          " の参考文を更新しますか？ 追加 " +
          adds.length +
          "件、更新 " +
          updates.length +
          "件、対象外 " +
          excluded.length +
          "件",
      )
    )
      return;
    try {
      for (const [i, file] of changed.entries()) {
        report(i + 1 + " / " + changed.length + " 件　" + file.source);
        const r = await request("documents", { project, ...file });
        if (r.id !== file.id)
          throw Error(file.source + " の内容を確認してください。");
      }
      await apply([...next, ...files.map((f) => f.id)]);
      notify("参考文を更新しました。検索への反映には時間がかかります。");
    } finally {
      report("");
    }
  }
  return (
    <>
      <article>
        <header>
          <h2>検索対象　{docs.length} 件</h2>
          <Button
            icon={<FilePlus2 size={16} />}
            label="文書を追加・更新"
            variant="primary"
            onClick={() => field.current?.click()}
          />
        </header>
        <p>
          校正とレビューのたびに、似た箇所を最大3件お手本として使います。参考文を追加しても、好みの学習は行われません。
        </p>
        <input
          hidden
          aria-label="参考文ファイル"
          type="file"
          multiple
          accept=".txt,.md,.markdown"
          ref={field}
          onChange={(e) => {
            const items = Array.from(e.target.files ?? []);
            e.target.value = "";
            void run(() => prepare(items));
          }}
        />
        <p>
          Markdown /
          テキスト（UTF-8）・同名の文書は更新します。旧版や対象外の文書は保存先に残ります。
        </p>
        {files.length > 0 && (
          <div className="plan">
            <label>
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => reset(e.target.checked)}
              />{" "}
              選んだファイルだけに全件置き換える
            </label>
            {(
              [
                ["追加", adds],
                ["更新", updates],
                ["変更なし", same],
                ["対象外", excluded],
              ] as const
            ).map(([label, group]) => (
              <p key={label}>
                <b>
                  {label} {group.length} 件
                </b>
                　{group.map((d) => d.source).join("、")}
              </p>
            ))}
            <footer>
              <Button label="キャンセル" onClick={clear} />
              <Button
                label="変更を反映"
                variant="primary"
                isDisabled={!adds.length && !updates.length && !excluded.length}
                onClick={() => run(sync)}
              />
            </footer>
          </div>
        )}
        {progress && <p role="status">{progress}</p>}
      </article>
      <div className="row">
        <div className="grow">
          <TextInput
            label="似た表現を検索"
            isLabelHidden
            placeholder="似た表現を検索"
            value={query}
            onChange={search}
          />
        </div>
        <Button
          label="検索"
          icon={<Search size={16} />}
          isDisabled={!query.trim() || query.length > 16000}
          onClick={() =>
            run(async () =>
              show(
                (await request("search", { project, text: query })).examples,
              ),
            )
          }
        />
        <Button
          label="一覧を更新"
          onClick={() =>
            run(async () => {
              clear();
              show(null);
              read(null);
              await refresh();
            })
          }
        />
      </div>
      {examples && (
        <article>
          <header>
            <b>検索結果　{examples.length} 件</b>
            <Button label="閉じる" onClick={() => show(null)} />
          </header>
          {examples.map((x, i) => (
            <p className="feedback" key={i}>
              <b>{x.source}</b>
              {"\n"}
              {x.text}
            </p>
          ))}
        </article>
      )}
      {docs.length > 0 && (
        <article>
          {[...docs]
            .sort((a, b) => a.source.localeCompare(b.source, "ja"))
            .map((d) => (
              <section className="doc" key={d.id}>
                <header>
                  <div>
                    <b>{d.source}</b>
                    <p>
                      {d.chunks} 分割 ・ {dateTime(d.indexed_at)}
                    </p>
                  </div>
                  <div className="row">
                    <Button
                      label={
                        preview?.source === d.source ? "閉じる" : "本文を見る"
                      }
                      onClick={() =>
                        run(async () =>
                          read(
                            preview?.source === d.source
                              ? null
                              : await request("document", {
                                  project,
                                  id: d.id,
                                }),
                          ),
                        )
                      }
                    />
                    <Button
                      variant="ghost"
                      label="対象から外す"
                      isDisabled={!!files.length}
                      onClick={() =>
                        run(async () => {
                          if (
                            confirm(
                              d.source +
                                " を検索対象から外しますか？ 保存済みの本文は残ります。",
                            )
                          )
                            await apply(ids.filter((id) => id !== d.id));
                        })
                      }
                    />
                  </div>
                </header>
                {preview?.source === d.source && (
                  <div className="preview">{preview.body}</div>
                )}
              </section>
            ))}
        </article>
      )}
    </>
  );
}
