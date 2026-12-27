import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { finish } from "@/lib/finish";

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
