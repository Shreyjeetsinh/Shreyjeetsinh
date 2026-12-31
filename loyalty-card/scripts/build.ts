import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

mkdirSync("dist/site", { recursive: true });
const html = readFileSync("src/web/index.html", "utf8");
for (const entry of ["demo", "app"]) {
  const { outputFiles } = await build({ entryPoints: [`src/web/${entry}.tsx`], bundle: true, minify: true, format: "esm", target: "es2022", jsx: "automatic", charset: "utf8", define: { "process.env.NODE_ENV": '"production"' }, write: false });
  const page = entry === "app" ? html.replace(/<meta name="claude:search"[^>]*>\n/, "").replace("Loyalty card demo", "Till") : html;
  const code = outputFiles[0]!.text.replaceAll("</script", "<\\/script").replace("/COMMIT/", `/${process.env.COMMIT ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "main"}/`);
  writeFileSync(`dist/${entry}.html`, page.replace("/*APP*/", () => code));
  if (entry === "demo") writeFileSync("dist/site/index.html", page.replace("/*APP*/", () => code)); // the public demo, hosted as one static page
}
