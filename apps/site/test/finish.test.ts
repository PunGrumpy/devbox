import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { clientPartsOf, faultsOf, finish } from "@/lib/finish";

const BUILT = `<!DOCTYPE html><html><head>
<link rel="stylesheet" href="/_next/static/css/a.css" data-precedence="next"/>
<link rel="preload" as="script" fetchPriority="low" href="/_next/static/chunks/b.js"/>
<link rel="preload" as="font" href="/_next/static/media/c.woff2" crossorigin=""/>
<script src="/_next/static/chunks/b.js" async=""></script>
</head><body><p>Hello</p><script>self.__next_f.push([1,"data"])</script></body></html>`;

const out = mkdtempSync(path.join(tmpdir(), "site-"));

let finished = "";

beforeAll(async () => {
  await Bun.write(
    `${out}/_next/static/css/a.css`,
    "@font-face{src:url(../media/c.woff2)}p{background:url(data:image/png,x)}"
  );
  await Bun.write(`${out}/_next/static/media/c.woff2`, "font");
  finished = await finish(BUILT, { out, script: "behave()" });
});

afterAll(() => {
  rmSync(out, { recursive: true });
});

describe("the page as it ships", () => {
  test("carries the site's two scripts and no other", () => {
    expect(finished.match(/<script/gu)).toHaveLength(2);
    expect(finished).toContain("<script>behave()</script></body>");
    expect(finished).toContain("font.load().catch(() => {}))</script></head>");
    expect(finished).not.toContain("b.js");
  });

  test("carries its styles, with their fonts in them", () => {
    expect(finished).not.toContain('rel="stylesheet"');
    expect(finished).toContain(
      "<style>@font-face{src:url(data:font/woff2;base64,Zm9udA==)}p{background:url(data:image/png,x)}</style>"
    );
  });

  test("keeps the words, and asks for no other file", () => {
    expect(finished).toContain("<p>Hello</p>");
    expect(finished).not.toContain("/_next/");
  });
});

const FONT = "url(data:font/woff2;base64,Zm9udA==)";

const GOOD = `<html><head><style>${FONT}${FONT}</style></head><body><div hidden=""></div><h1>Hello</h1><i data-copy></i><i data-picture><button hidden=""><svg></svg></button></i><script>on("[data-copy]","[data-picture]")</script></body></html>`;

describe("a build that broke the page", () => {
  test("has no fault in a good page", () => {
    expect(faultsOf(GOOD)).toEqual([]);
  });

  test.each([
    ["no styles", /<style>.*<\/style>/u, "", "no styles"],
    ["one font", FONT, "", "hold 1 fonts"],
    ["a font by its address", FONT, "url(/c.woff2)", "asks for a font file"],
    [
      "a font file beside them",
      "</head>",
      "<link href=/c.woff2></head>",
      "file",
    ],
    ["no heading", /<h1>.*<\/h1>/u, "", "0 h1"],
    [
      "its words hidden",
      "<h1>Hello</h1>",
      "<div hidden id=S:0><h1>Hello</h1></div>",
      "nobody is shown",
    ],
    ["no script", /<script>.*<\/script>/u, "", "script does not run"],
    ["an empty script", /on\(.*\)/u, "", "script does not run"],
    ["no picture", "data-picture", "data-photo", "no picture"],
    ["no copy button", "<i data-copy>", "<i>", "no copy button"],
  ])("says so for a page with %s", (_, good, bad, fault) => {
    expect(faultsOf(GOOD.replace(good, bad)).join(" ")).toContain(fault);
  });

  test("names each part that needs React in the browser, but the one that runs the script", async () => {
    await Bun.write(`${out}/components/behaviour.tsx`, '"use client";\n');
    await Bun.write(`${out}/components/still.tsx`, 'const a = "use client";\n');
    await Bun.write(`${out}/components/tabs.tsx`, "'use client'\n");
    await Bun.write(`${out}/app/deep/menu.tsx`, '// A menu\n\n"use client";\n');

    expect(await clientPartsOf(out)).toEqual([
      "app/deep/menu.tsx",
      "components/tabs.tsx",
    ]);
  });

  test("finds none in the site", async () => {
    expect(await clientPartsOf(path.join(import.meta.dir, ".."))).toEqual([]);
  });
});
