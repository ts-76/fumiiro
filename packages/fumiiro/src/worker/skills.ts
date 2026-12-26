import skills from "#skills";
export const resources = skills.flatMap((s) => s.resources);
export const manifests = skills.map(({ uri, frontmatter, resources }) => ({
  uri,
  frontmatter,
  resources: resources.map(({ uri, size, digest }) => ({ uri, size, digest })),
}));
export function guide(name = "fumiiro-writer") {
  return skills
    .find((s) => s.frontmatter.name === name)
    ?.resources.map((r) => r.text)
    .join("\n");
}
