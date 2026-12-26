import skills from "./skill-source.ts";
import { writeFileSync } from "node:fs";
writeFileSync(
  new URL("../skills.generated.mjs", import.meta.url),
  "export default " + JSON.stringify(skills) + ";\n",
);
