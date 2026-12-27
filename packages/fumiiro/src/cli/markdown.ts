export type WritingProfile = {
  project: string;
  instructions: string;
  purpose?: string;
  purposeInstructions?: string;
  purposes?: { purpose: string; instructions: string }[];
  model?: null | {
    id: number;
    tendencies: { label: string; weight: number }[];
  };
  origins?: { origin: string; total: number }[];
  documents?: { source: string; text: string }[];
  edits?: { id: number; origin: string; before: string; after: string }[];
};
// Quote excerpts as data even if the source contains headings or code fences.
const quote = (value: string) =>
  value
    .split(/\r?\n/)
    .map((s) => "> " + s)
    .join("\n");
export function markdown(data: WritingProfile) {
  const lines = [
    "# " + data.project,
    "",
    "## 文体方針",
    quote(data.instructions || "未設定"),
  ];
  if (data.purpose)
    lines.push(
      "",
      "## 用途 · " + data.purpose,
      quote(data.purposeInstructions || "未設定"),
    );
  else
    for (const p of data.purposes ?? [])
      lines.push("", "## 用途 · " + p.purpose, quote(p.instructions));
  if (data.model)
    lines.push(
      "",
      "## 学習した傾向 · #" + data.model.id,
      ...data.model.tendencies.map(
        (t) => "- " + t.label + " (" + t.weight + ")",
      ),
    );
  if (data.origins?.length)
    lines.push(
      "",
      "## 履歴の出所",
      ...data.origins.map((r) => "- " + r.origin + " · " + r.total),
    );
  for (const doc of data.documents ?? [])
    lines.push("", "## 参考文書", quote(doc.source), quote(doc.text));
  for (const edit of data.edits ?? [])
    lines.push(
      "",
      "## 修正例 #" + edit.id + " · " + edit.origin,
      quote(edit.before),
      "↓",
      quote(edit.after),
    );
  return lines.join("\n");
}
