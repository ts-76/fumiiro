export const labels = [
  "文の長さ",
  "段落の長さ",
  "敬体の割合",
  "感嘆符の頻度",
  "読点の頻度",
  "箇条書きの割合",
  "一人称の頻度",
  "疑問文の頻度",
];
export function features(text: string) {
  const prose = text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .trim();
  const sentences =
    prose.split(/[。！？!?\n]+/).filter((s) => s.trim()).length || 1;
  const paragraphs = prose.split(/\n\s*\n/).length;
  const count = (re: RegExp) => (prose.match(re) || []).length / sentences;
  return [
    prose.length / sentences / 80,
    prose.length / paragraphs / 250,
    count(/(?:です|ます|でした|ました|ません)[。！？!?\n]/g),
    count(/[！!]/g),
    count(/、/g),
    count(/^\s*[-*] /gm),
    count(/自分|私|僕/g),
    count(/[？?]/g),
  ].map((x) => Math.min(x, 2));
}
