/** The most bytes a secret's value has, as MAX_SECRET_BYTES in packages/machine/src/project.ts. */
export const MAX_SECRET_BYTES = 2500;

const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u;

const KEY = /^[A-Za-z_][\w.-]*$/u;

const HELD = {
  "'": /^'(?<held>[^']*)'(?<after>.*)/u,
  '"': /^"(?<held>(?:[^"\\]|\\.)*)"(?<after>.*)/u,
} as const;

const isBlank = (text: string) => {
  const said = text.trim();

  return said === "" || said.startsWith("#");
};

/** One secret as a person types or pastes it. */
export interface Entry {
  readonly name: string;
  readonly value: string;
}

/** What is wrong with a secret's name, or undefined when a machine takes it. */
export const nameProblem = (name: string) => {
  if (name === "") {
    return "Give it a name.";
  }

  return NAME.test(name)
    ? undefined
    : "Use letters, digits and _, such as DATABASE_URL, 64 at most.";
};

/** What is wrong with a secret's value, or undefined when a machine takes it. It never says the value. */
export const valueProblem = (value: string) => {
  if (value === "") {
    return "Give it a value.";
  }

  if (/[\r\n]/u.test(value)) {
    return "A value is one line. Encode one of several, as base64 does.";
  }

  return new TextEncoder().encode(value).length > MAX_SECRET_BYTES
    ? `A value is ${MAX_SECRET_BYTES} bytes at most.`
    : undefined;
};

const assignIn = (line: string) => {
  const at = line.indexOf("=");

  const name = line
    .slice(0, Math.max(0, at))
    .trim()
    .replace(/^export\s+/u, "");

  return KEY.test(name) ? { name, rest: line.slice(at + 1).trim() } : null;
};

const ESCAPED = new Map([
  ["n", "\n"],
  ["r", "\r"],
  ["t", "\t"],
  ...['"', "\\", "$", "`"].map((each) => [each, each] as const),
]);

const unescaped = (held: string) =>
  held.replaceAll(
    /\\(?<after>.)/gu,
    (whole, after: string) => ESCAPED.get(after) ?? whole
  );

const quotedIn = (quote: keyof typeof HELD, text: string) => {
  const { after = "", held } = HELD[quote].exec(text)?.groups ?? {};

  if (held === undefined || !isBlank(after)) {
    return null;
  }

  return {
    lines: held.split("\n").length,
    value: quote === '"' ? unescaped(held) : held,
  };
};

const valueIn = (rest: string, below: readonly string[]) => {
  const quote = rest.charAt(0);

  return quote === '"' || quote === "'"
    ? quotedIn(quote, [rest, ...below].join("\n"))
    : { lines: 1, value: (rest.split(/\s#/u)[0] ?? "").trim() };
};

/**
 * The secrets in a pasted `.env`, in its order, the last of a name winning, or null when the text is
 * not one. The quotes around a value go, and so do the escapes in double ones, as in a program that reads
 * the file, since a container is given what it is sent. {@link valueProblem} then says which of them a
 * machine cannot keep.
 */
export const entriesIn = (text: string) => {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const found = new Map<string, string>();

  let at = 0;

  while (at < lines.length) {
    const line = lines[at] ?? "";
    const assign = assignIn(line);

    const read =
      assign === null ? null : valueIn(assign.rest, lines.slice(at + 1));

    if (isBlank(line)) {
      at += 1;
    } else if (assign === null || read === null) {
      return null;
    } else {
      found.delete(assign.name);
      found.set(assign.name, read.value);
      at += read.lines;
    }
  }

  return found.size === 0
    ? null
    : Array.from(found, ([name, value]) => ({ name, value }) satisfies Entry);
};
