import { expect, test, type Page } from "@playwright/test";
async function enter(p: Page) {
  const response = await p.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  const create = p
    .getByRole("button", { name: /プロジェクトを(作成|追加)/ })
    .first();
  await create.click();
  const name = "case-" + crypto.randomUUID();
  await p.getByLabel("プロジェクト名").fill(name);
  await p.getByRole("button", { name: "作成", exact: true }).click();
  await expect(p.getByRole("combobox")).toHaveValue(name);
  await expect(p.getByText("test@example.org")).toBeVisible();
  return name;
}
test("record, undo, train, retrain and isolate projects", async ({
  page: p,
}) => {
  const errors: Error[] = [];
  p.on("pageerror", (e) => errors.push(e));
  p.on("dialog", (d) => d.accept());
  const click = (name: string) =>
    p.getByRole("button", { name, exact: true }).click();
  await enter(p);
  const draft = p.getByLabel("原稿", { exact: true }),
    edited = p.getByLabel("修正版", { exact: true });
  await draft.fill("試します。よろしくお願いします。");
  await edited.fill("試す。");
  await draft.fill("別の原稿です。");
  await expect(p.getByRole("button", { name: "修正版を採用" })).toBeDisabled();
  await draft.fill("試します。よろしくお願いします。");
  await click("修正版を採用");
  await click("好みの記録");
  await click("取り消す");
  await expect(p.getByText("記録を取り消しました。")).toBeVisible();
  await click("推敲");
  await click("原稿を採用");
  await click("文体設定");
  await p.getByLabel("文体方針").fill("句読点を控える");
  await click("方針を保存");
  await expect(p.getByText("方針を保存しました。")).toBeVisible();
  await click("採用履歴から学習");
  await expect(p.getByRole("button", { name: "再学習する" })).toBeDisabled();
  await click("推敲");
  await click("文体を比較");
  await expect(p.getByText(/学習した好み/)).toBeVisible();
  await edited.fill("試す。完了。");
  await click("修正版を採用");
  await click("好みの記録");
  await click("再学習する");
  await expect(p.getByText(/使用中のモデル.*2 ペア/)).toBeVisible();
  await p.setViewportSize({ width: 390, height: 844 });
  await click("Open navigation");
  await click("推敲");
  await expect(draft).toBeVisible();
  expect(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  await click("Open navigation");
  await click("プロジェクトを追加");
  await p.getByLabel("プロジェクト名").fill("other-" + crypto.randomUUID());
  await click("作成");
  await expect(draft).toHaveValue("");
  expect(errors).toEqual([]);
});
test("review, rewrite and search use the active project", async ({ page }) => {
  const draft = "この文を見直します。",
    revised = "この文を推敲します。";
  const calls: unknown[] = [];
  for (const [action, json] of Object.entries({
    review: { text: "語尾を確認", sources: ["example.md"] },
    rewrite: { text: revised, sources: [] },
    search: { examples: [{ source: "example.md", text: "参考文の一節" }] },
  })) {
    await page.route("**/v1/" + action, (route) => {
      calls.push(route.request().postDataJSON());
      return route.fulfill({ json });
    });
  }
  const project = await enter(page);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.getByLabel("原稿", { exact: true }).fill(draft);
  await click("レビュー");
  await expect(page.getByText("語尾を確認")).toBeVisible();
  await click("校正する");
  await expect(page.getByLabel("修正版", { exact: true })).toHaveValue(revised);
  await click("参考文");
  await page.getByPlaceholder("似た表現を検索").fill("推敲");
  await click("検索");
  await expect(page.getByText("参考文の一節")).toBeVisible();
  expect(calls).toEqual([
    { project, text: draft },
    { project, text: draft },
    { project, text: "推敲" },
  ]);
  await click("推敲");
  await expect(page.getByLabel("原稿", { exact: true })).toHaveValue(draft);
});
test("preview additions, retain existing files and explicitly remove one", async ({
  page,
}) => {
  await enter(page);
  page.on("dialog", (d) => d.accept());
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("参考文");
  const docs = new Map<
    string,
    { title: string; source: string; body: string; id: string }
  >();
  let ids: string[] = [];
  await page.route("**/v1/documents", (route) => {
    const d = route.request().postDataJSON();
    docs.set(d.id, d);
    return route.fulfill({ json: { id: d.id } });
  });
  await page.route("**/v1/activate", (route) => {
    const d = route.request().postDataJSON();
    expect(d.expected).toEqual(ids);
    ids = d.ids;
    return route.fulfill({ json: { documents: ids.length } });
  });
  await page.route("**/v1/documents-list", (route) =>
    route.fulfill({
      json: {
        documents: ids.map((id) => ({
          ...docs.get(id),
          chunks: 1,
          indexed_at: "2026-01-01 00:00:00",
        })),
      },
    }),
  );
  await page.route("**/v1/document", (route) =>
    route.fulfill({ json: docs.get(route.request().postDataJSON().id) }),
  );
  for (const name of ["sample.md", "second.md"]) {
    await page.getByLabel("参考文ファイル").setInputFiles({
      name,
      mimeType: "text/markdown",
      buffer: Buffer.from("# 見本\nテスト用の本文"),
    });
    await expect(page.getByText(/追加 1 件/)).toBeVisible();
    await click("変更を反映");
    await expect(page.getByText(name, { exact: true })).toBeVisible();
  }
  expect(ids).toHaveLength(2);
  expect(docs.get(ids[0])?.title).toBe("見本");
  await page.getByRole("button", { name: "本文を見る" }).first().click();
  await expect(page.getByText(/テスト用の本文/)).toBeVisible();
  await page.getByRole("button", { name: "対象から外す" }).first().click();
  await expect(page.getByText(/検索対象\s+1 件/)).toBeVisible();
});
