import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parse } from "yaml";

// Only ship explicitly reviewed files. Never include local drafts or credentials.
const files = { writer: "context", reviewer: "review", learner: "feedback" };
export default Object.entries(files).map(([role, reference]) => {
  const name = "fumiiro-" + role;
  const resources = ["SKILL.md", "references/" + reference + ".md"].map(
    (path) => {
      const text = readFileSync(
        new URL("../../../skills/" + name + "/" + path, import.meta.url),
        "utf8",
      );
      return {
        uri: "skill://" + name + "/" + path,
        name: path,
        mimeType: "text/markdown",
        text,
        size: Buffer.byteLength(text),
        digest: "sha256:" + createHash("sha256").update(text).digest("hex"),
      };
    },
  );
  const frontmatter: { name: string; description: string } = parse(
    resources[0].text.match(/^---\n([\s\S]+?)\n---\n/)?.[1] ?? "",
  );
  if (frontmatter.name !== name || !frontmatter.description)
    throw Error("Invalid skill " + name);
  return { uri: resources[0].uri, frontmatter, resources };
});
