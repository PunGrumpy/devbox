import path from "node:path";
import tailwind from "@tailwindcss/postcss";
import postcss from "../../../node_modules/.bun/postcss@8.5.23/node_modules/postcss";
import { SET_SHELL } from "../lib/first-paint";

const here = import.meta.dir;
const hub = path.join(here, "..");
const media = path.join(hub, "out/_next/static/media");
const sheets: string[] = [];

const made = await Bun.build({
  define: { "process.env.NODE_ENV": '"production"' },
  entrypoints: [path.join(here, "main.tsx")],
  minify: true,
  plugins: [
    {
      name: "hub",
      setup(build) {
        build.onResolve({ filter: /^next\/image$/u }, () => ({ path: path.join(here, "image.tsx") }));
        build.onResolve({ filter: /^@\/world\/(market|boxes)$/u }, () => ({ path: path.join(here, "no-world.ts") }));
        build.onLoad({ filter: /\.css$/u }, async ({ path: file }) => {
          sheets.push(await Bun.file(file).text());
          return { contents: "", loader: "js" };
        });
      },
    },
  ],
  target: "browser",
});

if (!made.success) {
  console.error(made.logs);
  process.exit(1);
}

const js = await made.outputs[0]!.text();
const base = await Bun.file(path.join(hub, "app/globals.css")).text();
const from = path.join(hub, "app/globals.css");
const css = (await postcss([tailwind({ optimize: true })]).process(`${base}\n${sheets.join("\n")}\n${await Bun.file(path.join(here, "proto.css")).text()}`, { from })).css;
const files = [...new Bun.Glob("*.woff2").scanSync(media)];
const b64 = async (start: string) => {
  const file = files.find((each) => each.startsWith(start));
  return Buffer.from(await Bun.file(path.join(media, file!)).arrayBuffer()).toString("base64");
};
const fonts = `@font-face{font-family:Geist;src:url(data:font/woff2;base64,${await b64("605ce01b")}) format("woff2");font-weight:100 900}@font-face{font-family:GeistMono;src:url(data:font/woff2;base64,${await b64("07a39a8a")}) format("woff2");font-weight:100 900}:root{--font-geist-sans:Geist;--font-geist-mono:GeistMono}`;
const safe = (text: string) => text.replaceAll("</script", "<\\/script");
const look = `const q=new URLSearchParams(location.search);const look=q.get("look");if(look==="dark"||look==="light"){localStorage.setItem("devbox.theme",look)}else{try{localStorage.removeItem("devbox.theme")}catch{}}`;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>devbox hub</title><style>${fonts}\n${css}</style><script>try{${look}}catch{}</script><script type="module">${safe(SET_SHELL)}</script></head><body><div id="root"></div><script type="module">${safe(js)}</script></body></html>`;
const to = process.argv[2] ?? path.join(here, "../../../../skills-prototype.html");
await Bun.write(to, html);
console.log(`${Math.round(html.length / 1024)} KB, js ${Math.round(js.length / 1024)}, css ${Math.round(css.length / 1024)}`);
