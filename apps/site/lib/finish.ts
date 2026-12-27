import { brotliCompressSync } from "node:zlib";

import { Glob } from "bun";

const OUT = new URL("../out", import.meta.url).pathname;
const LIMIT_BYTES = 45_000;
const STYLESHEET = "link[rel=stylesheet]";
const FONT = /url\((?<path>[^)]+\.woff2)\)/gu;

const FONTS_FIRST =
  "<script>document.fonts.forEach((font) => font.load().catch(() => {}))</script>";

const fileAt = (out: string, href: string, from = "/") =>
  Bun.file(
    `${out}${new URL(href, new URL(from, "https://site.example")).pathname}`
  );

const styleOf = async (out: string, href: string) => {
  const css = await fileAt(out, href).text();

  const fonts = await Promise.all(
    [...css.matchAll(FONT)].map(async ({ groups }) => {
      const font = await fileAt(out, groups?.path ?? "", href).bytes();

      return `url(data:font/woff2;base64,${font.toBase64()})`;
    })
  );

  return `<style>${css.replaceAll(FONT, () => fonts.shift() ?? "")}</style>`;
};

/**
 * A page as `next build` exports it to `out`, made into one file. React and the framework's data go,
 * which a page that is only text and pictures has no use for. The styles, the fonts and `script` go
 * in the HTML. The fonts load from the head, since a browser would wait until it lays out text, and
 * that text would then move.
 */
export const finish = async (
  html: string,
  { out, script }: { out: string; script: string }
) => {
  const hrefs = new Set<string>();

  new HTMLRewriter()
    .on(STYLESHEET, {
      element: (element) => {
        hrefs.add(element.getAttribute("href") ?? "");
      },
    })
    .transform(html);

  const styles = new Map(
    await Promise.all(
      [...hrefs].map(async (href) => [href, await styleOf(out, href)] as const)
    )
  );

  return new HTMLRewriter()
    .on("script, link[as=script], link[as=font]", {
      element: (element) => {
        element.remove();
      },
    })
    .on(STYLESHEET, {
      element: (element) => {
        const style = styles.get(element.getAttribute("href") ?? "") ?? "";
        element.replace(style, { html: true });
      },
    })
    .on("head", {
      element: (element) => {
        element.append(FONTS_FIRST, { html: true });
      },
    })
    .on("body", {
      element: (element) => {
        element.append(`<script>${script}</script>`, { html: true });
      },
    })
    .transform(html);
};

const bundled = async () => {
  const { outputs } = await Bun.build({
    entrypoints: [new URL("start.ts", import.meta.url).pathname],
    format: "iife",
    minify: true,
    target: "browser",
  });

  const text = await outputs[0]?.text();

  if (text === undefined || text.includes("</script")) {
    throw new Error(
      "The site's script did not build to one that fits in the HTML."
    );
  }

  return text.trim();
};

if (import.meta.main) {
  const script = await bundled();

  for await (const name of new Glob("*.html").scan(OUT)) {
    const file = fileAt(OUT, name);
    await file.write(await finish(await file.text(), { out: OUT, script }));
  }

  const page = await fileAt(OUT, "index.html").text();
  const weight = brotliCompressSync(page).length;

  console.log(`index.html: ${(weight / 1000).toFixed(1)} kB`);

  if (weight > LIMIT_BYTES) {
    throw new Error(
      `The page weighs ${weight} bytes, over the ${LIMIT_BYTES} it may.`
    );
  }
}
