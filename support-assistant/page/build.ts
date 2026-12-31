import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import tailwind from "@tailwindcss/postcss";
import { build } from "esbuild";
import postcss from "postcss";

/** Builds the whole demo into one HTML file that needs no server: page/dist/index.html. */
const at = (path: string) => resolve(import.meta.dirname, path);

const bundle = await build({
  entryPoints: [at("main.tsx")],
  bundle: true,
  write: false,
  minify: true,
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "no-server",
      setup(b) {
        const swap = { "@/lib/api": "api.ts", "next/link": "next-link.tsx", "next/navigation": "next-navigation.ts" };
        for (const [from, to] of Object.entries(swap)) b.onResolve({ filter: new RegExp(`^${from}$`) }, () => ({ path: at(to) }));
      },
    },
  ],
});

const source = at("../app/globals.css");
const css = (await postcss([tailwind({ optimize: true })]).process(await readFile(source, "utf8"), { from: source })).css;
const font = await readFile(at("../node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2"), "base64");
const face = `@font-face{font-family:"Schibsted Grotesk Variable";font-weight:400 900;font-display:swap;src:url(data:font/woff2;base64,${font}) format("woff2")}`;

const js = bundle.outputFiles[0].text.replaceAll("</script", "<\\/script");
const html = (await readFile(at("index.html"), "utf8")).replace("/*css*/", () => face + css).replace("/*js*/", () => js);
await mkdir(at("dist"), { recursive: true });
await writeFile(at("dist/index.html"), html);
console.log(`page/dist/index.html, ${Math.round(html.length / 1024)} KB`);
