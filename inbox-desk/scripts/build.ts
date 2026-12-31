import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

mkdirSync("dist", { recursive: true });
const html = readFileSync("src/web/index.html", "utf8");
for (const [entry, out] of [["main.local", "page"], ["main.http", "local"]]) {
  const { outputFiles } = await build({ entryPoints: [`src/web/${entry}.ts`], bundle: true, format: "esm", target: "es2022", charset: "utf8", write: false });
  writeFileSync(`dist/${out}.html`, html.replace("/*APP*/", () => outputFiles[0]!.text.replaceAll("</script", "<\\/script")));
}
