import { describe, expect, test } from "bun:test";

import {
  ANSWER_HEADERS,
  pageHeaders,
} from "../../../packages/cli/src/hub/headers";
import { hashOf, MAX_LINE, pageHeadersFile } from "../headers/policy";

const FIRST = `try{const theme="a < b && c > d"}catch{}`;
const SECOND = `self.__next_f.push([1,"<p>สวัสดี</p>"])`;

const INDEX = `<!doctype html><html><head>
<script type="module">${FIRST}</script>
<script src="/_next/static/a.js" async=""></script></head>
<body><p>text</p><script>${SECOND}</script></body></html>`;

const NOT_FOUND = `<!doctype html><script>${SECOND}</script><script>3</script>`;

const policyFor = (...pages: readonly string[]) => {
  const { "content-security-policy": policy = "" } = {
    ...pageHeaders(pageHeadersFile(pages)),
  };

  return new Map(
    policy.split("; ").map((directive) => {
      const [name = "", ...sources] = directive.split(" ");

      return [name, sources] as const;
    })
  );
};

describe("the headers of the built page", () => {
  test("name each inline script of every page once, and let no other run", () => {
    expect(policyFor(INDEX, NOT_FOUND).get("script-src")).toEqual([
      "'self'",
      hashOf(FIRST),
      hashOf(SECOND),
      hashOf("3"),
    ]);
  });

  test("hash a script as a browser does", () => {
    expect(hashOf("alert('Hello, world.');")).toBe(
      "'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='"
    );
  });

  test("send the page's own requests to the hub alone, and what is not named nowhere", () => {
    const policy = policyFor(INDEX);

    expect(policy.get("connect-src")).toEqual(["'self'"]);

    for (const shut of [
      "default-src",
      "base-uri",
      "form-action",
      "frame-ancestors",
      "object-src",
    ]) {
      expect(policy.get(shut)).toEqual(["'none'"]);
    }
  });

  test("say the rest as every answer of the hub does", () => {
    const { "content-security-policy": policy, ...page } = pageHeaders(
      pageHeadersFile([INDEX])
    );

    expect(policy).toContain("script-src");
    expect({ ...ANSWER_HEADERS, ...page }).toEqual({ ...ANSWER_HEADERS });
  });

  test("stop the build when a line is longer than Cloudflare reads", () => {
    const scripts = Array.from(
      { length: 40 },
      (_, i) => `<script>${i}</script>`
    );

    expect(() => pageHeadersFile([scripts.join("")])).toThrow(String(MAX_LINE));
  });
});
