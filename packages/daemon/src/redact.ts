import { stripVTControlCharacters } from "node:util";

import { Option } from "effect";

/** What stands in a text for a secret or an email address. */
export const HIDDEN = "[redacted]";

const AFTER_KEPT = `$<kept>${HIDDEN}`;

interface Secret {
  readonly what: string;
  readonly pattern: RegExp;
  readonly as: typeof HIDDEN | typeof AFTER_KEPT;
}

// WARNING: a service writes the text these read and devboxd runs them as root, so each must take time linear in the line; change none without the hostile lines in redaction.test.ts.
const NAME = String.raw`(?:pass(?:word|wd|phrase)|[_-]pass|pwd(?!["']?[=:]\s?["']?[\/~])|secret|token|_auth|(?:api|auth|access|private|secret|signing|encryption)[ _-]?key)(?:[_-]?(?:hash|base))?\d{0,3}`;

const SAYS = String.raw`${NAME}\\{0,7}["']?\]?\s{0,8}(?:=>|:=|[=:])\s{0,8}`;

const ENCODED = "%(?:25){0,3}";

const FLAG = String.raw`(?<![\w-])--?(?=[a-z])[\w-]*?${NAME}(?:\s{1,8}|\\{0,7}["'],\s{0,8})`;

const WORDS_AFTER_A_COLON = [
  "a",
  "an",
  "authentication",
  "basic",
  "bearer",
  "cannot",
  "could",
  "denied",
  "empty",
  "error",
  "expired",
  "failed",
  "false",
  "flag",
  "has",
  "incorrect",
  "invalid",
  "is",
  "malformed",
  "mismatch",
  "missing",
  "must",
  "nil",
  "no",
  "none",
  "not",
  "null",
  "ok",
  "option",
  "rejected",
  "required",
  "revoked",
  "signature",
  "the",
  "too",
  "true",
  "unauthorized",
  "undefined",
  "unexpected",
  "unknown",
  "unset",
  "was",
  "wrong",
].join("|");

const ORDINARY = String.raw`(?:${WORDS_AFTER_A_COLON})(?=[,;&]|\s|$|[.:!?)\]}"']{1,3}(?:\s|$))`;

const DIAGNOSIS = String.raw`(?:${WORDS_AFTER_A_COLON})(?:\s(?:${WORDS_AFTER_A_COLON})){0,7}[.!]?$`;

const ALREADY = String.raw`\[(?:redacted|link kept)`;

const BARE = String.raw`(?![=>:]|\[?\\{0,7}["']|-----BEGIN|${ALREADY}|${ORDINARY})(?:[^\s&,;"']|[&,;](?!\s|$|["']?[\w.%-]{1,64}["']?[=:])|["'](?![\s,;:}\])]|$))+`;

const OPENS = String.raw`(?<quote>\\{0,7}["'])`;

const QUOTED = String.raw`(?!${ALREADY})(?:(?!\k<quote>)(?:\\\\(?:\\[\\"'])?|\\.|[^\\]))+`;

const anyCase = (source: string) => new RegExp(source, "gisu");

const USERINFO =
  /(?<kept>:(?:\\{0,7}\/){2}[^\s:/?#@"<>[]*:)(?!\d{1,5}[?#])[^\s/"<>]+(?=@)/gu;

const CUT_USERINFO =
  /(?<kept>:(?:\\{0,7}\/){2}[^\s:/?#@"<>[]*:)(?!\d{1,5}(?:[?#]|[.,;)\]]?$))[^\s/"<>@]+$/gu;

/**
 * `line` without the password in any URL, also one the line ends in before its `@`. What else hides
 * part of a URL runs after this, since it could take the `@` that tells a password.
 */
export const withoutUserinfo = (line: string) =>
  line.replaceAll(USERINFO, AFTER_KEPT).replaceAll(CUT_USERINFO, AFTER_KEPT);

const SECRETS: readonly Secret[] = [
  {
    what: "a PEM private key, as much of it as this line holds",
    pattern:
      /(?<kept>-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----).+?(?=-----END |$)/gsu,
    as: AFTER_KEPT,
  },
  {
    what: "an Authorization header's credentials",
    pattern: anyCase(
      String.raw`(?<kept>authorization\\{0,7}["']?\s{0,8}(?:=>|[=:])\s{0,8}\[?\\{0,7}["']?(?:basic|bearer|token)\s{1,8})(?!${ALREADY}|${ORDINARY})[^\s"'\\]+`
    ),
    as: AFTER_KEPT,
  },
  {
    what: "an Authorization header with no scheme, told from a sentence by its digit",
    pattern: anyCase(
      String.raw`(?<kept>authorization\\{0,7}["']?\s{0,8}(?:=>|[=:])\s{0,8}\[?\\{0,7}["']?)(?=[^\s"'\\]{0,64}\d)[^\s"'\\]{8,}`
    ),
    as: AFTER_KEPT,
  },
  {
    what: "a bearer token with no header, told from a sentence by its digit",
    pattern:
      /(?<kept>\bbearer\s{1,8})(?=[\w.~+/-]{0,64}\d)[\w.~+/-]{16,}={0,2}/giu,
    as: AFTER_KEPT,
  },
  {
    what: "passphrase: value, which may hold spaces, told from a diagnosis by any word one does not use",
    pattern: anyCase(
      String.raw`(?<kept>passphrase\s{0,8}:\s{0,8})(?!\\{0,7}["']|\s|${ALREADY}|${DIAGNOSIS}).+`
    ),
    as: AFTER_KEPT,
  },
  {
    what: "passphrase=value, which may hold spaces and start with any word",
    pattern: anyCase(
      String.raw`(?<kept>passphrase\s{0,8}=\s{0,8})(?!\\{0,7}["']|\s|${ALREADY}).+`
    ),
    as: AFTER_KEPT,
  },
  {
    what: "key=value, key: value and JSON, with the value in quotes",
    pattern: anyCase(String.raw`(?<kept>${SAYS}\[?${OPENS})${QUOTED}`),
    as: AFTER_KEPT,
  },
  {
    what: "key=value and key: value",
    pattern: anyCase(`(?<kept>${SAYS})${BARE}`),
    as: AFTER_KEPT,
  },
  {
    what: "--flag value, with the value in quotes",
    pattern: anyCase(`(?<kept>${FLAG}${OPENS})${QUOTED}`),
    as: AFTER_KEPT,
  },
  {
    what: "--flag value",
    pattern: anyCase(`(?<kept>${FLAG})(?!-)${BARE}`),
    as: AFTER_KEPT,
  },
  {
    what: "a one-time code in a link's query, such as OAuth's",
    pattern: anyCase(
      String.raw`(?<kept>(?:[?&#]|\\u0026|&amp;)(?:(?:auth|authorization|device|join|user)_)?code=)(?!${ALREADY})[^\s&#"'<>\\]+`
    ),
    as: AFTER_KEPT,
  },
  {
    what: "a token or one-time code in a link another link carries, such as T3 Code's app link",
    pattern: anyCase(
      String.raw`(?<kept>(?:${NAME}|${ENCODED}(?:3F|26|23)(?:(?:auth|authorization|device|join|user)_)?code)${ENCODED}3D)(?!${ALREADY})(?:(?!${ENCODED}26)[^\s&"'<>\\])+`
    ),
    as: AFTER_KEPT,
  },
  {
    what: "a row of a QR code, which T3 Code draws its pairing link as",
    pattern: /[█▀▄](?<=[▀▄]|█(?=[█ ]{0,200}[▀▄]))[█▀▄ ]{20,}/gu,
    as: HIDDEN,
  },
  {
    what: "a JWT, or a cloudflared tunnel token, which starts the same way",
    pattern: /eyJ[\w-]{16,}={0,2}(?:\.[\w-]*){0,4}/gu,
    as: HIDDEN,
  },
  {
    what: "a GitHub token",
    pattern: /(?:gh[a-z]_[A-Za-z0-9]{16,}|github_pat_\w{16,})/gu,
    as: HIDDEN,
  },
  {
    what: "a GitLab token",
    pattern:
      /gl(?:agent|cbt|dt|ft|imt|oas|pat|ptt|rt|rtr|soat|wt)-[\w.-]{16,}/gu,
    as: HIDDEN,
  },
  {
    what: "an OpenAI or Anthropic key",
    pattern: /(?<![A-Za-z0-9])sk-(?=[\w-]{0,64}\d)[\w-]{16,}/gu,
    as: HIDDEN,
  },
  {
    what: "an AWS access key id",
    pattern: /(?<![A-Z0-9])A(?:KIA|SIA)[A-Z0-9]{16}/gu,
    as: HIDDEN,
  },
  {
    what: "a Slack token",
    pattern: /(?:xox[a-z]|xapp)-[\w.-]{10,}/gu,
    as: HIDDEN,
  },
  {
    what: "a Slack webhook's path",
    pattern:
      /(?<kept>hooks\.slack\.com\\{0,7}\/(?:services|workflows)\\{0,7}\/)[^\s"'<>]+/gu,
    as: AFTER_KEPT,
  },
  {
    what: "a Cloudflare token",
    pattern: /(?<![A-Za-z0-9])cf(?:ast|at|k|ut)_[A-Za-z0-9]{16,}/gu,
    as: HIDDEN,
  },
  {
    what: "a Tailscale key",
    pattern: /tskey-[\w-]{10,}/gu,
    as: HIDDEN,
  },
  {
    what: "a Tailscale sign-in link, which tailscaled prints to its journal",
    pattern: /(?<kept>login\.tailscale\.com\\{0,7}\/)[^\s"'<>]+/gu,
    as: AFTER_KEPT,
  },
  {
    what: "an npm token",
    pattern: /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{16,}/gu,
    as: HIDDEN,
  },
];

const KEY_BEGINS = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/gu;

const KEY_ENDS = /-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/u;

const KEY_LINE =
  /^(?<kept>(?:.*[:|\]])?\s*["'`]?)[A-Za-z0-9+/=]+(?:\\r)?(?:\\n?)?(?:["'`][\s+,]*|\s*)$/su;

const KEY_HEADER =
  /(?:^|[\s"'`])(?:Proc-Type|DEK-Info|Version|Comment): |[:|\]]\s*$|^\s*$/u;

const QUOTED_BLANK = /^(?:.*[:|\]])?\s*["'`](?:\\r)?(?:\\n)?["'`][\s+,]*$/su;

const isBeforeBody = (line: string) =>
  KEY_HEADER.test(line) || QUOTED_BLANK.test(line);

/** A line without its secrets, and whether the line after it is inside a private key. */
export interface Redacted {
  readonly text: string;
  readonly inKey: boolean;
}

/** Whether `line` begins a private key that it does not end. */
export const opensKey = (line: string) => {
  const last = [...line.matchAll(KEY_BEGINS)].at(-1);

  return last !== undefined && !KEY_ENDS.test(line.slice(last.index));
};

/**
 * `line` with `[redacted]` for each secret in it: one with a known shape, or the value of a key or
 * a flag whose name says it holds one, which keeps its name. Pass a line whole, since a secret cut
 * short may look like none. `inKey` is the answer for the line before, so the lines of a private
 * key are hidden too. The first line that could not be part of a key ends it, so a service cannot
 * hide what it prints next by starting one.
 */
export const redact = (line: string, inKey: boolean) => {
  if (inKey && KEY_LINE.test(line)) {
    return {
      text: line.replace(KEY_LINE, AFTER_KEPT),
      inKey: true,
    } satisfies Redacted;
  }

  let text = withoutUserinfo(line);

  for (const { as, pattern } of SECRETS) {
    text = text.replace(pattern, as);
  }

  return {
    text,
    inKey: opensKey(line) || (inKey && isBeforeBody(line)),
  } satisfies Redacted;
};

const endsOlderKey = ({ opensBefore, text }: StandingLine) => {
  const end = text.search(KEY_ENDS);
  const begin = text.search(KEY_BEGINS);

  return !opensBefore && end !== -1 && (begin === -1 || end < begin);
};

const isKeyText = (line: string) => KEY_LINE.test(line) || isBeforeBody(line);

const beforeKeyEnd = (lines: readonly StandingLine[]) => {
  const inside = new Set<number>();
  let ending = false;

  for (const [back, line] of lines.toReversed().entries()) {
    ending = endsOlderKey(line) || (ending && isKeyText(line.text));

    if (ending) {
      inside.add(lines.length - 1 - back);
    }
  }

  return inside;
};

const KEY_WIDE = /(?<![\w+/=])[A-Za-z0-9+/]{40,}={0,2}(?![\w+/=])/u;

/**
 * `lines`, which follow one another, each without its secrets. The lines of a private key whose
 * first line came before them are told by the line that ends the key after them. While that line has
 * yet to come, `cut`, which says more lines came before these, tells them by their look: the first
 * lines, as many as could be part of a key, when one is as wide as a key's.
 */
export const redactLines = (lines: readonly StandingLine[], cut: boolean) => {
  const inside = beforeKeyEnd(lines);
  const other = lines.findIndex(({ text }) => !isKeyText(text));
  const first = other === -1 ? lines : lines.slice(0, other);
  let inKey = cut && first.some(({ text }) => KEY_WIDE.test(text));

  return lines.map(({ opensBefore, text }, i) => {
    const redacted = redact(text, inKey || opensBefore || inside.has(i));
    ({ inKey } = redacted);

    return redacted.text;
  });
};

const ESCAPE = "\u001B";

const CUT_CODE = /^(?:\[[0-?]*[ -/]*|\]\P{Cc}*|\()?$/u;

const CURSOR_SAVES = new RegExp(`${ESCAPE}[78](?=[A-Za-z])`, "gu");

const APART = "\u0000";

const withoutCutCode = (text: string) => {
  const at = text.lastIndexOf(ESCAPE);

  return at !== -1 && CUT_CODE.test(text.slice(at + 1))
    ? text.slice(0, at)
    : text;
};

/**
 * `text` without terminal codes, also one it ends in part way, and control characters. The codes that
 * save and restore the cursor go first, since Node takes the letter after one for part of it.
 */
export const plain = (text: string) =>
  stripVTControlCharacters(
    withoutCutCode(text).replaceAll(CURSOR_SAVES, APART)
  ).replaceAll(/[^\P{Cc}\t]/gu, "");

interface StandingLine {
  readonly text: string;
  /** Whether a redraw before that one begins a private key it does not end. */
  readonly opensBefore: boolean;
}

/** How `line` stands after each carriage return in it drew it again. */
export const standing = (line: string) => {
  const redraws = line
    .split("\r")
    .map(plain)
    .filter((text) => text.trim() !== "");

  return {
    text: redraws.at(-1) ?? "",
    opensBefore: redraws.slice(0, -1).some(opensKey),
  } satisfies StandingLine;
};

const TOKEN_BEGINS = new RegExp(
  [
    "eyJ",
    "gh[a-z]_",
    "github_pat_",
    "gl(?:agent|cbt|dt|ft|imt|oas|pat|ptt|rt|rtr|soat|wt)-",
    "(?<![A-Za-z0-9])sk-",
    "(?<![A-Z0-9])A(?:KIA|SIA)",
    "xox[a-z]-",
    "xapp-",
    "(?<![A-Za-z0-9])cf(?:ast|at|k|ut)_",
    "tskey-",
    "(?<![A-Za-z0-9])npm_",
  ].join("|"),
  "u"
);

const CREDENTIAL_BEGINS = anyCase(
  String.raw`(?<kept>(?:\bbearer\s{1,8}|authorization\\{0,7}["']?\s{0,8}(?:=>|[=:])\s{0,8}\[?\\{0,7}["']?))(?!${ALREADY}|${ORDINARY}|(?:basic|bearer|token)\s)[^\s"'\\]{1,80}$`
);

/**
 * `text`, already without its secrets, also without the token it ends in, which may be too short to
 * look like one until the rest of it is written.
 */
export const withoutUnfinished = (text: string) => {
  const word = text.search(/[^\w.-][\w.-]*$/u) + 1;
  const token = text.slice(word).search(TOKEN_BEGINS);

  return token === -1
    ? text.replace(CREDENTIAL_BEGINS, AFTER_KEPT)
    : text.slice(0, word + token) + HIDDEN;
};

/** Whether `lines`, each of which could be part of a private key, hold one as wide as a key's. */
export const looksLikeKey = (lines: readonly string[]) =>
  lines.some((line) => KEY_WIDE.test(plain(line)));

const CUT_START = /^(?:.{0,200}$|[^\r]{0,80}-)/su;

/**
 * Whether the line after `lines`, as a log holds them, is inside a private key that begins in them.
 * None when each of them could be part of a key that begins further back. `cut` says the first of
 * them may lack its start.
 */
export const endsInKey = (lines: readonly string[], cut: boolean) => {
  for (const [back, line] of lines.toReversed().entries()) {
    if (cut && back === lines.length - 1 && CUT_START.test(line)) {
      return Option.none<boolean>();
    }

    const { opensBefore, text } = standing(line);
    const opens = opensKey(text);

    if (opens || opensBefore || !isKeyText(text)) {
      return Option.some(opens || (opensBefore && isKeyText(text)));
    }
  }

  return Option.none<boolean>();
};

const EMAIL =
  /[^\s@<>()"',;:]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){0,8}\.[a-z]{2,24}/giu;

/**
 * `text` as one line that may leave the machine: no control character, secret or email address, and
 * `most` characters at most.
 */
export const sendable = (text: string, most: number) => {
  const clean = redact(plain(text.replaceAll(/\s+/gu, " ")), false)
    .text.replaceAll(EMAIL, HIDDEN)
    .trim();

  const chars = clean.match(/./gsu) ?? [];

  return chars.length > most ? `${chars.slice(0, most - 1).join("")}…` : clean;
};
