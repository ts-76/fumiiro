export function studio() {
  const nonce = crypto.randomUUID();
  return new Response(page.replaceAll("NONCE", nonce), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'nonce-" +
        nonce +
        "'; style-src 'nonce-" +
        nonce +
        "'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const page = String.raw`<!doctype html>
<html lang="ja">
  <meta charset="utf-8" /><meta
    name="viewport"
    content="width=device-width,initial-scale=1"
  />
  <title>Fumiiro Studio</title>
  <style nonce="NONCE">
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      background: #f7f6f1;
      color: #262f2c;
      font:
        15px/1.7 system-ui,
        sans-serif;
    }
    header,
    nav,
    .row {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    header {
      padding: 18px 5%;
      background: #fffefb;
      border-bottom: 1px solid #deded6;
    }
    strong {
      font: bold 26px Georgia;
      letter-spacing: -1px;
    }
    i {
      font: 700 11px system-ui;
      letter-spacing: 2px;
      color: #a44131;
    }
    svg {
      width: 34px;
    }
    main {
      max-width: 1160px;
      margin: 32px auto;
      padding: 0 24px;
    }
    nav {
      border-bottom: 1px solid #d9dad3;
      gap: 24px;
    }
    button,
    input,
    textarea {
      font: inherit;
      color: inherit;
      border-radius: 8px;
      border: 1px solid #d4d8d3;
      background: #fffefb;
      padding: 9px 14px;
      max-width: 100%;
    }
    button {
      cursor: pointer;
      font-weight: 550;
    }
    button:hover {
      background: #eaece6;
    }
    button:disabled {
      opacity: 0.5;
    }
    nav button {
      background: none;
      border: 0;
      border-radius: 0;
      padding: 12px 0;
      border-bottom: 3px solid transparent;
    }
    nav button[aria-selected="true"] {
      border-color: #b44833;
      color: #9a3728;
    }
    .primary {
      color: white;
      background: #175c50;
      border-color: #175c50;
    }
    .primary:hover {
      background: #13483e;
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 18px;
      margin: 20px 0;
    }
    label {
      display: block;
      font-size: 14px;
      font-weight: 600;
    }
    textarea,
    pre {
      width: 100%;
      padding: 20px;
      display: block;
      resize: vertical;
      min-height: 170px;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font: 16px/1.95 system-ui;
      background: #fffefa;
      border-radius: 10px;
      border: 1px solid #deded6;
      margin: 8px 0;
    }
    #draft,
    #result {
      min-height: 365px;
    }
    #status,
    small {
      color: #646c67;
      font-size: 13px;
    }
    #status {
      min-height: 26px;
      margin: 16px 0;
    }
    #status.error {
      color: #a22;
    }
    h1 {
      font: 600 25px/1.4 system-ui;
      margin: 8px 0 16px;
    }
    #login {
      max-width: 420px;
      margin: 12vh auto;
    }
    #login input {
      width: 100%;
      margin: 12px 0;
    }
    #project {
      width: 200px;
      margin-left: auto;
    }
    #reason {
      flex: 1;
    }
    section {
      padding-bottom: 40px;
    }
    [hidden] {
      display: none !important;
    }
    @media (max-width: 700px) {
      .grid {
        grid-template-columns: 1fr;
      }
      main {
        padding: 0 16px;
        margin: 18px auto;
      }
      nav {
        gap: 14px;
        font-size: 14px;
      }
      #project {
        margin: 0;
        width: 100%;
      }
      #draft,
      #result {
        min-height: 230px;
      }
      .row > * {
        flex: auto;
      }
    }
  </style>
  <header>
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" rx="10" fill="#175c50" />
      <path
        d="M9 30Q10 10 31 8Q29 29 9 30M9 30L25 14"
        stroke="#fffefb"
        fill="none"
        stroke-width="2"
      />
      <circle cx="29" cy="29" r="3" fill="#f6ac80" /></svg
    ><strong>Fumiiro</strong><i>STUDIO</i>
    <input
      title="既存のプロジェクトを選択するか、新しい名前を入力"
      id="project"
      list="names"
      aria-label="プロジェクト"
      placeholder="プロジェクト名"
      value="default"
      hidden
    /><datalist id="names"></datalist><button id="logout" hidden>切断</button>
  </header>
  <main>
    <section id="login">
      <h1>文色のスタジオに接続</h1>
      <label
        >アクセストークン<input
          type="password"
          id="token"
          autocomplete="off" /></label
      ><button class="primary" id="connect">接続する</button>
    </section>
    <nav hidden>
      <button data-page="edit">推敲</button
      ><button data-page="library">参考文</button
      ><button data-page="learn">文体と学習</button
      ><button data-page="history">履歴</button>
    </nav>
    <div role="status" id="status"></div>
    <section id="edit" hidden>
      <div class="row">
        <button id="review">レビュー</button
        ><button class="primary" id="rewrite">校正する</button
        ><button id="rank">好みに近い順を確認</button>
      </div>
      <div class="grid">
        <label
          >原稿<textarea
            id="draft"
            maxlength="16000"
            placeholder="ここに原稿を入力"
          ></textarea></label
        ><label
          >候補・修正版<textarea
            id="result"
            maxlength="16000"
            placeholder="校正結果を編集するか、別の候補を入力"
          ></textarea>
        </label>
      </div>
      <div class="row">
        <input
          id="reason"
          maxlength="500"
          placeholder="選んだ理由（任意）"
        /><button id="left">原稿を採用して記録</button
        ><button id="right">修正版を採用して記録</button>
      </div>
      <pre id="feedback" hidden></pre>
    </section>
    <section id="library" hidden>
      <h1>参考文</h1>
      <div class="row">
        <input
          type="file"
          id="files"
          multiple
          accept=".txt,.md,text/plain,text/markdown"
        /><button id="sync">検索対象を入れ替える</button>
      </div>
      <p>
        <small
          >選んだファイルの全文を保存します。以前の版は検索対象から外れ、保存先には残ります。</small
        >
      </p>
      <div class="row">
        <input id="query" placeholder="検索する文章" /><button id="search">
          検索</button
        ><button id="list">一覧</button>
      </div>
      <pre id="docs"></pre>
    </section>
    <section id="learn" hidden>
      <h1>文体の方針</h1>
      <textarea
        id="instructions"
        maxlength="2000"
        placeholder="例：結論を先に書く。語尾はやわらかく、断定を避ける。"
      ></textarea>
      <div class="row">
        <button id="save">方針を保存</button
        ><button class="primary" id="train">採用記録から学習</button>
      </div>
      <pre id="model"></pre>
    </section>
    <section id="history" hidden>
      <h1>採用と学習の履歴</h1>
      <pre id="log"></pre>
    </section>
  </main>
  <script nonce="NONCE">
    const $ = (id) => document.getElementById(id),
      nav = document.querySelector("nav");
    let token = "",
      project = "",
      busy = false;
    function status(s, error = false) {
      $("status").textContent = s;
      $("status").className = error ? "error" : "";
    }
    async function api(route, data = {}) {
      const r = await fetch("/v1/" + route, {
        method: "POST",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ project, ...data }),
      });
      const value = await r.json().catch(() => null);
      if (!r.ok)
        throw Error(
          value?.error ||
            (r.status === 401
              ? "トークンを確認してください"
              : "リクエストに失敗しました (" + r.status + ")"),
        );
      return value;
    }
    function run(fn) {
      return async () => {
        if (busy) return;
        busy = true;
        status("処理中…");
        const controls = document.querySelectorAll("button,input,textarea");
        controls.forEach((c) => (c.disabled = true));
        try {
          const result = await fn();
          status(result || "完了しました");
        } catch (e) {
          status(e.message, true);
        } finally {
          busy = false;
          controls.forEach((c) => (c.disabled = false));
        }
      };
    }
    function on(id, fn) {
      $(id).onclick = run(fn);
    }
    function show(id, s) {
      $(id).hidden = false;
      $(id).textContent = s;
    }
    function summary(m) {
      return !m
        ? "まだ学習していません"
        : "モデル #" +
            m.id +
            "　" +
            m.pairs +
            " ペア　" +
            m.trainedAt +
            " UTC\n" +
            (m.validation
              ? "直近の検証ペアで一致 " +
                m.validation.correct +
                "/" +
                m.validation.total +
                "（同点 " +
                m.validation.ties +
                "）"
              : "検証には10ペア以上が必要です") +
            "\n" +
            m.tendencies.map((t) => t.label + "　" + t.weight).join("\n");
    }
    async function list() {
      const r = await api("documents-list");
      show(
        "docs",
        r.documents
          .map((d) => d.source + "　" + d.chunks + " 区切り")
          .join("\n") || "参考文はありません",
      );
    }
    async function page(id) {
      document
        .querySelectorAll("main section")
        .forEach((s) => (s.hidden = s.id !== id));
      nav
        .querySelectorAll("button")
        .forEach((b) => b.setAttribute("aria-selected", b.dataset.page === id));
      if (id === "library") await list();
      if (id === "learn") {
        const r = await api("profile");
        $("instructions").value = r.instructions;
        show("model", summary(r.model));
      }
      if (id === "history") {
        const r = await api("history");
        show(
          "log",
          [
            ...r.models.map(summary),
            ...r.revisions.map(
              (x) =>
                x.recorded_at +
                " UTC\n採用：" +
                x.chosen +
                "\n不採用：" +
                x.rejected +
                "\n理由：" +
                x.reason,
            ),
          ].join("\n\n") || "記録はありません",
        );
      }
      return "プロジェクト：" + project;
    }
    nav
      .querySelectorAll("button")
      .forEach((b) => (b.onclick = run(() => page(b.dataset.page))));
    on("connect", async () => {
      token = $("token").value.trim();
      const r = await api("projects");
      $("token").value = "";
      $("names").replaceChildren(...r.projects.map((n) => new Option(n, n)));
      project = $("project").value =
        r.projects.find((n) => n !== "fumiiro-demo") || "default";
      nav.hidden = $("logout").hidden = $("project").hidden = false;
      return page("edit");
    });
    $("token").onkeydown = (e) => {
      if (e.key === "Enter") $("connect").click();
    };
    $("logout").onclick = () => location.reload();
    $("project").onchange = run(async () => {
      const next = $("project").value.trim();
      $("project").value = next;
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(next)) {
        $("project").value = project;
        throw Error("英数字、ハイフン、下線で指定してください");
      }
      if (next === project) return project;
      if (
        ($("draft").value || $("result").value) &&
        !confirm("入力中の文章をクリアして切り替えますか？")
      ) {
        $("project").value = project;
        return project;
      }
      project = next;
      document
        .querySelectorAll("textarea,section input")
        .forEach((c) => (c.value = ""));
      document.querySelectorAll("pre").forEach((c) => (c.textContent = ""));
      $("feedback").hidden = true;
      return page("edit");
    });
    for (const action of ["review", "rewrite"])
      on(action, async () => {
        if (
          action === "rewrite" &&
          $("result").value &&
          !confirm("修正版を上書きしますか？")
        )
          return "キャンセルしました";
        const r = await api(action, { text: $("draft").value });
        if (action === "review") show("feedback", r.text);
        else {
          $("result").value = r.text;
          $("feedback").hidden = true;
        }
        return r.sources?.length
          ? "参考文：" + r.sources.join("、")
          : "参考文なし";
      });
    const pair = () => [$("draft").value, $("result").value];
    on("rank", async () => {
      const r = await api("rank", { candidates: pair() });
      show(
        "feedback",
        r.ranking
          .map((x) => ["原稿", "修正版"][x.index] + "　" + x.score.toFixed(3))
          .join("\n"),
      );
    });
    ["left", "right"].forEach((id, i) =>
      on(id, async () => {
        const r = await api("prefer", {
          chosen: pair()[i],
          rejected: pair()[1 - i],
          reason: $("reason").value,
        });
        return !r.recorded
          ? "登録済みです"
          : r.informative
            ? "採用を記録しました"
            : "文体特徴が同じため履歴にのみ記録しました";
      }),
    );
    on("list", list);
    on("sync", async () => {
      const files = [...$("files").files];
      if (new Set(files.map((f) => f.name)).size !== files.length)
        throw Error("同じファイル名があります");
      if (!files.length || files.length > 1000)
        throw Error("1〜1000件のファイルを選択してください");
      if (
        !confirm(
          project +
            " の検索対象を選択した " +
            files.length +
            " 件に入れ替えますか？",
        )
      )
        return "キャンセルしました";
      const ids = [];
      for (const file of files) {
        if (file.size > 600000) throw Error("サイズ超過");
        const body = new TextDecoder("utf-8", { fatal: true }).decode(
          await file.arrayBuffer(),
        );
        if (body.includes("\0")) throw Error("テキストのみ対応しています");
        ids.push(
          (
            await api("documents", {
              source: file.name,
              title: file.name,
              body,
            })
          ).id,
        );
      }
      await api("activate", { ids });
      await list();
      return "同期を受け付けました。検索への反映には時間がかかります";
    });
    on("search", async () => {
      const r = await api("search", { text: $("query").value });
      show(
        "docs",
        r.examples.map((x) => x.source + "\n" + x.text).join("\n\n") ||
          "該当なし",
      );
    });
    on("save", async () => {
      await api("configure", { instructions: $("instructions").value });
      if (![...$("names").options].some((o) => o.value === project))
        $("names").append(new Option(project, project));
      return "方針を保存しました";
    });
    on("train", async () => {
      show("model", summary((await api("train")).model));
    });
  </script>
</html>
`;
