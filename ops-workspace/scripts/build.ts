import { mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

/** Makes two builds from the same screens: dist/app for the Node.js server, and dist/page/index.html, one file with no server. */
const at = (path: string) => new URL(`../${path}`, import.meta.url).pathname;
const template = await readFile(at("src/web/index.html"), "utf8");
const font = await readFile(at("node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2"), "base64");
const face = `@font-face{font-family:"Hanken Grotesk Variable";font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,${font}) format("woff2")}\n`;
const css = face + (await readFile(at("src/web/style.css"), "utf8"));

async function bundle(local: boolean) {
  const result = await build({
    entryPoints: [at("src/web/main.tsx")], bundle: true, write: false, minify: true, format: "esm", target: "es2023", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: local ? [{ name: "no-server", setup: (b) => void b.onResolve({ filter: /^\.\/client\.ts$/ }, () => ({ path: at("src/web/client.local.ts") })) }] : [],
  });
  return result.outputFiles[0]!.text;
}
const fill = (head: string, body: string) => template.replace("<!--head-->", () => head).replace("<!--body-->", () => body);

await mkdir(at("dist/app"), { recursive: true });
await mkdir(at("dist/page"), { recursive: true });
await writeFile(at("dist/app/app.css"), css);
await writeFile(at("dist/app/app.js"), await bundle(false));
await writeFile(at("dist/app/index.html"), fill('<link rel="stylesheet" href="/app.css">', '<script type="module" src="/app.js"></script>'));
const page = fill(`<style>${css}</style>`, `<script type="module">${(await bundle(true)).replaceAll("</script", "<\\/script")}</script>`);
await writeFile(at("dist/page/index.html"), page);
console.log(`dist/page/index.html is ${Math.round(page.length / 1024)} KB`);
