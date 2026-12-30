/** What neither the page nor an answer does: sit in a frame, send a form or move its own base. */
export const SHUT = [
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
] as const;

/** A policy as the header holds it. */
export const policyOf = (directives: readonly string[]) =>
  directives.join("; ");

const POLICY = "content-security-policy";

/**
 * What the hub sends with everything. `same-origin` tells no other site where a link was followed,
 * and unlike `no-referrer` it never makes a browser send `Origin: null`, which the hub refuses.
 */
export const PLAIN_HEADERS = {
  "referrer-policy": "same-origin",
  "x-content-type-options": "nosniff",
} as const;

/** What the hub sends with all but its page, so a browser that opens an answer runs nothing in it. */
export const ANSWER_HEADERS = {
  ...PLAIN_HEADERS,
  [POLICY]: policyOf(["default-src 'none'", ...SHUT]),
} as const;

/** The file in the built page that holds its headers, as Cloudflare reads them. */
export const HEADERS_FILE = "/_headers";

const EVERY_PATH = "/*";
const RULE_LINE = /^\s+(?<name>[\w-]+): (?<value>.+)$/u;

/** The file that has Cloudflare send `headers` with every file of the page. */
export const headersFile = (headers: Readonly<Record<string, string>>) =>
  [
    EVERY_PATH,
    ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`),
    "",
  ].join("\n");

const NOT_SAID = { ...PLAIN_HEADERS, [POLICY]: policyOf(SHUT) };

/**
 * The headers `headersFile` wrote. A page built before the build wrote them has inline scripts
 * nobody counted, so its policy leaves scripts alone.
 */
export const pageHeaders = (file: string | undefined) => {
  const [path, ...lines] = file?.split("\n") ?? [];

  return path === EVERY_PATH
    ? Object.fromEntries(
        lines.flatMap((line) => {
          const { name, value } = RULE_LINE.exec(line)?.groups ?? {};

          return name === undefined || value === undefined
            ? []
            : [[name, value] as const];
        })
      )
    : NOT_SAID;
};
