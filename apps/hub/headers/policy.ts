import { createHash } from "node:crypto";

import {
  headersFile,
  PLAIN_HEADERS,
  policyOf,
  SHUT,
} from "../../../packages/cli/src/hub/headers";

/** The longest line Cloudflare reads in `_headers`. It leaves out a longer one. */
export const MAX_LINE = 2000;

/** The scripts written into `html` itself, which run only when the policy names them. */
export const inlineScripts = (html: string) => {
  const scripts: string[] = [];
  let isInline = false;

  new HTMLRewriter()
    .on("script", {
      element: (script) => {
        isInline = !script.hasAttribute("src");

        if (isInline) {
          scripts.push("");
        }
      },
      text: ({ text }) => {
        if (isInline) {
          scripts.push(`${scripts.pop() ?? ""}${text}`);
        }
      },
    })
    .transform(html);

  return scripts;
};

/** How the policy names an inline script. */
export const hashOf = (script: string) =>
  `'sha256-${createHash("sha256").update(script).digest("base64")}'`;

const pagePolicy = (pages: readonly string[]) => {
  const hashes = new Set(
    pages.flatMap((page) => inlineScripts(page).map(hashOf))
  );

  return policyOf([
    "default-src 'none'",
    ["script-src 'self'", ...hashes].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https: http:",
    "font-src 'self'",
    "connect-src 'self'",
    ...SHUT,
  ]);
};

/**
 * The `_headers` file for a page whose HTML files are `pages`. Its scripts are the page's own files
 * and the ones the build wrote into the HTML. Styles may stay inline, since React writes them there.
 * Pictures come from any address: a project's icon is on its own domain, which no build knows and
 * which may have no certificate.
 */
export const pageHeadersFile = (pages: readonly string[]) => {
  const file = headersFile({
    ...PLAIN_HEADERS,
    "content-security-policy": pagePolicy(pages),
  });

  const longest = Math.max(...file.split("\n").map((line) => line.length));

  if (longest > MAX_LINE) {
    throw new Error(
      `A line of _headers has ${longest} characters and Cloudflare reads ${MAX_LINE}, so the page would have no policy.`
    );
  }

  return file;
};
