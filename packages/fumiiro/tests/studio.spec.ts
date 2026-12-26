import { expect, test, type Page } from "@playwright/test";
async function setup(page: Page, projects = ["writing", "notes"]) {
  const calls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/v1/")) calls.push(req.url().split("/v1/")[1]);
  });
  await page.route("**/v1/projects", (r) => r.fulfill({ json: { projects } }));
  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  return calls;
}
test("first sync guide has no creation form", async ({ page }) => {
  const calls = await setup(page, []);
  await expect(
    page.getByText("fumiiro login http://127.0.0.1:8977", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("fumiiro sync --dry-run", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("input,textarea")).toHaveCount(0);
  expect(calls).toEqual(["session", "projects"]);
});
test("read-only project metrics, source and history", async ({ page }) => {
  const doc = {
    id: "a".repeat(48),
    source: "example.md",
    chunks: 12,
    indexed_at: "2026-01-01 01:23:45",
  };
  await page.route("**/v1/overview", (r) =>
    r.fulfill({
      json: {
        generation: "@cf/test/generation",
        embedding: "@cf/test/embedding",
        vectors: 134,
      },
    }),
  );
  await page.route("**/v1/documents-list", (r) =>
    r.fulfill({
      json: {
        documents:
          r.request().postDataJSON().project === "writing" ? [doc] : [],
      },
    }),
  );
  await page.route("**/v1/document", (r) =>
    r.fulfill({ json: { ...doc, body: "参考文の本文", title: "サンプル" } }),
  );
  const calls = await setup(page);
  await expect(page.getByText("@cf/test/generation")).toBeVisible();
  await expect(page.getByText("134")).toBeVisible();
  await expect(page.getByRole("meter")).toHaveAttribute("value", "12");
  await page.getByRole("button", { name: "参考文書一覧" }).click();
  await page.locator("summary").click();
  await expect(page.getByText("参考文の本文")).toBeVisible();
  await page.getByText("採用履歴", { exact: true }).click();
  await expect(page.getByText(/採用履歴 · 0 件/)).toBeVisible();
  await page.getByRole("combobox").selectOption("notes");
  await expect(page.getByText("検索対象の文書はありません。")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("combobox")).toHaveValue("notes");
  await page.getByText("CLIで追加", { exact: true }).click();
  await expect(page.getByText(/fumiiro init --project/).first()).toBeVisible();
  expect([...new Set(calls)].sort()).toEqual([
    "document",
    "documents-list",
    "history",
    "overview",
    "profile",
    "projects",
    "report",
    "session",
  ]);
});
test("local D1 records, optional Vectorize and narrow screens", async ({
  page,
}) => {
  const project = "case-" + crypto.randomUUID();
  const res = await page.request.post("/v1/prefer", {
    headers: { Origin: "http://127.0.0.1:8977" },
    data: {
      project,
      chosen: "こちらを採用します。",
      rejected: "不採用です。よろしくお願いします。",
    },
  });
  expect(res.ok()).toBe(true);
  expect(
    (
      await page.request.post("/v1/feedback", {
        headers: { Origin: "http://127.0.0.1:8977" },
        data: {
          project,
          purpose: "blog",
          variant: "context",
          skills: ["yomiyasu", "suiko"],
          outcome: "edited",
          eventId: "case",
        },
      })
    ).ok(),
  ).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, [project]);
  await expect(page.getByText("取得不可")).toBeVisible();
  await expect(page.getByText(/手動登録 1 件/)).toBeVisible();
  await expect(page.getByText(/修正して採用 1 件/)).toBeVisible();
  await expect(page.getByText(/context \+ suiko \+ yomiyasu/)).toBeVisible();
  const fits = async () =>
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  await fits();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByText("採用履歴", { exact: true }).click();
  await page.locator("summary").click();
  await expect(
    page.getByText("不採用です。よろしくお願いします。"),
  ).toBeVisible();
  await fits();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByText("CLIで追加", { exact: true }).click();
  await expect(page.getByText("CLIでプロジェクトを追加")).toBeVisible();
  await fits();
});
test("retrieve writing skill over HTTP from the local Worker", async ({
  request,
}) => {
  const call = async (method: string, params: Record<string, string> = {}) => {
    const protocol = "2026-07-28";
    const response = await request.post("/mcp", {
      headers: {
        Origin: "http://127.0.0.1:8977",
        "Mcp-Protocol-Version": protocol,
        "Mcp-Method": method,
        ...(params.uri ? { "Mcp-Name": params.uri } : {}),
      },
      data: {
        id: 1,
        jsonrpc: "2.0",
        method,
        params: {
          ...params,
          _meta: {
            "io.modelcontextprotocol/protocolVersion": protocol,
            "io.modelcontextprotocol/clientInfo": {
              name: "test",
              version: "1",
            },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      },
    });
    expect(response.ok()).toBe(true);
    return (await response.json()).result;
  };
  const { skills } = await call("skills/list");
  expect(skills).toHaveLength(3);
  for (const entry of skills) {
    expect((await call("skills/get", { uri: entry.uri })).skill).toEqual(entry);
    for (const resource of entry.resources) {
      const { contents } = await call("resources/read", { uri: resource.uri });
      const bytes = new TextEncoder().encode(contents[0].text);
      expect(bytes.length).toBe(resource.size);
      expect(
        "sha256:" +
          Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString(
            "hex",
          ),
      ).toBe(resource.digest);
    }
  }
});
