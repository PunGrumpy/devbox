import { isUtf8 } from "node:buffer";

const COMMENT = /^\s*(?:#.*)?$/u;
const NAMED = /^\s*(?<name>[A-Za-z_][A-Za-z0-9_]*)=/u;
const EXPORT = /^\s*export\s+/u;
const NAMELESS = /^\s*=/u;
const ENDS_A_KEY = /^\s*\w+={1,2}\s*$/u;

/** The name a line of an env file sets, or undefined where it sets none docker would take. */
export const nameIn = (line: string) => NAMED.exec(line)?.groups?.name;

const whyNot = (line: string) => {
  if (EXPORT.test(line)) {
    return 'starts with "export"';
  }

  if (!line.includes("=")) {
    return 'has no "="';
  }

  return NAMELESS.test(line)
    ? 'has no name before the "="'
    : 'needs a name of only A-Z, a-z, 0-9 and "_", with no digit first and no space in it or after it';
};

const lineOf = (line: string, isText: boolean) => {
  const isBlank = COMMENT.test(line);
  const name = nameIn(line);

  if (!isText) {
    return { isBlank, line, name, why: "is not UTF-8 text" };
  }

  return {
    isBlank,
    line,
    name,
    why: isBlank || name !== undefined ? null : whyNot(line),
  };
};

const mayGoOn = ({ isBlank, line }: ReturnType<typeof lineOf>) =>
  !isBlank && nameIn(line.replace(EXPORT, "")) === undefined;

/**
 * What the env file in `bytes` sets, and each line docker would not take by its number and what is
 * wrong with it, in words that follow "line 3". Neither says any of a line but a name.
 *
 * A bad line may be the rest of a key pasted over many lines, whose last one can look like a name.
 * So beside a bad line no name with nothing after its `=` is told, and none that comes after a line
 * that is no setting at all.
 */
export const readEnv = (bytes: Uint8Array) => {
  const raw = Buffer.from(bytes).toString("latin1").split("\n");

  const lines = new TextDecoder()
    .decode(bytes)
    .split("\n")
    .map((line, at) =>
      lineOf(line, isUtf8(Buffer.from(raw[at] ?? "", "latin1")))
    );

  const wrong = lines.flatMap(({ why }, at) =>
    why === null ? [] : [{ line: at + 1, why }]
  );

  const end = lines.findIndex((line) => line.why !== null && mayGoOn(line));

  const names = lines
    .slice(0, end === -1 ? lines.length : end)
    .flatMap(({ line, name }) =>
      name === undefined || (wrong.length > 0 && ENDS_A_KEY.test(line))
        ? []
        : [name]
    );

  return { names, wrong };
};
