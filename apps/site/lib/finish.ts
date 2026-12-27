import { brotliCompressSync } from "node:zlib";

import { Glob } from "bun";

const SITE = new URL("..", import.meta.url).pathname;
const OUT = `${SITE}out`;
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

const FONTS = 2;

/**
 * What is wrong with a finished front page, in words, or nothing. Each of these follows from how
 * Next writes its HTML, so a new version can break the page without failing its own build.
 */
export const faultsOf = (html: string) => {
  const found = { copy: 0, h1: 0, hidden: "", picture: 0, style: "" };
  let script = "";

  const count = (name: "copy" | "h1" | "picture") => ({
    element: () => {
      found[name] += 1;
    },
  });

  new HTMLRewriter()
    .on("h1", count("h1"))
    .on("[data-copy]", count("copy"))
    .on("[data-picture]", count("picture"))
    .on("[hidden]", {
      text: ({ text }) => {
        found.hidden += text;
      },
    })
    .on("style", {
      text: ({ text }) => {
        found.style += text;
      },
    })
    .on("body > script", {
      text: ({ text }) => {
        script += text;
      },
    })
    .transform(html);

  const fonts = found.style.split("url(data:font/woff2;base64,").length - 1;

  const holds = [
    [found.style !== "", "It has no styles."],
    [fonts === FONTS, `Its styles hold ${fonts} fonts, not ${FONTS}.`],
    [!html.includes(".woff2"), "It asks for a font file."],
    [found.h1 === 1, `It has ${found.h1} h1 headings, not one.`],
    [found.hidden.trim() === "", "It holds words nobody is shown."],
    [
      script.includes("[data-copy]") && script.includes("[data-picture]"),
      "Its script does not run the copy button and the picture.",
    ],
    [
      found.copy > 0 && found.picture > 0,
      "It has no copy button or no picture for its script to run.",
    ],
  ] as const;

  return holds.flatMap(([isTrue, fault]) => (isTrue ? [] : [fault]));
};

const CLIENT = /^(?:"use client"|'use client')/mu;
const RUNS_THE_SCRIPT = "components/behaviour.tsx";

/**
 * The parts under `site` that ask for React in the browser. They would work under `next dev` and do
 * nothing in the build, which leaves React out.
 */
export const clientPartsOf = async (site: string) => {
  const parts: string[] = [];

  for await (const name of new Glob(
    "{app,components}/**/*.{js,jsx,ts,tsx}"
  ).scan(site)) {
    if (
      name !== RUNS_THE_SCRIPT &&
      CLIENT.test(await Bun.file(`${site}/${name}`).text())
    ) {
      parts.push(name);
    }
  }

  return parts.toSorted();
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
  const clientParts = await clientPartsOf(SITE);

  if (clientParts.length > 0) {
    throw new Error(
      `The build leaves React out, so these would do nothing: ${clientParts.join(", ")}. Put what they do in lib/behave.ts.`
    );
  }

  const script = await bundled();

  for await (const name of new Glob("*.html").scan(OUT)) {
    const file = fileAt(OUT, name);
    await file.write(await finish(await file.text(), { out: OUT, script }));
  }

  const page = await fileAt(OUT, "index.html").text();
  const faults = faultsOf(page);

  if (faults.length > 0) {
    throw new Error(`The front page is broken. ${faults.join(" ")}`);
  }

  const weight = brotliCompressSync(page).length;

  console.log(`index.html: ${(weight / 1000).toFixed(1)} kB`);

  if (weight > LIMIT_BYTES) {
    throw new Error(
      `The page weighs ${weight} bytes, over the ${LIMIT_BYTES} it may.`
    );
  }
}
