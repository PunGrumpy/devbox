export type TokenKind = "function" | "operator" | "plain" | "property";

interface Token {
  at: number;
  kind: TokenKind;
  text: string;
}

const OPERATORS = new Set(["|", "||", "&&", ";", ">", ">>", "<"]);

const isSpace = (text: string) => text.trim() === "";

const startsCommand = (before: string | undefined) =>
  before === undefined || OPERATORS.has(before) || before.includes("\n");

const kindOf = (text: string, previous: string | undefined) => {
  if (isSpace(text)) {
    return "plain" satisfies TokenKind;
  }

  if (OPERATORS.has(text)) {
    return "operator" satisfies TokenKind;
  }

  if (startsCommand(previous)) {
    return "function" satisfies TokenKind;
  }

  return (text.startsWith("-") ? "property" : "plain") satisfies TokenKind;
};

const ASSIGNMENT = /^[A-Za-z_]\w*=/u;

const split = (token: Token) => {
  const name = token.kind === "function" ? ASSIGNMENT.exec(token.text) : null;

  if (name === null) {
    return [token] satisfies Token[];
  }

  const value = token.text.slice(name[0].length);

  return [
    { at: token.at, kind: "property", text: name[0] } satisfies Token,
    ...(value === ""
      ? []
      : [
          {
            at: token.at + name[0].length,
            kind: "plain",
            text: value,
          } satisfies Token,
        ]),
  ];
};

export const shellTokens = (line: string) => {
  const pieces = [...line.matchAll(/\s+|\S+/gu)];

  return pieces.flatMap(({ 0: text, index }, position) =>
    split({
      at: index,
      kind: kindOf(
        text,
        pieces
          .slice(0, position)
          .findLast(
            ({ 0: before }) => !isSpace(before) || before.includes("\n")
          )?.[0]
      ),
      text,
    })
  );
};
