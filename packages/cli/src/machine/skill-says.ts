import { sendable } from "@devbox/daemon/redact.ts";
import { MOST_DESCRIPTION_CHARS } from "@devbox/machine/skills-list.ts";
import { Option, Result, Schema } from "effect";

/** The start of a description, and whether that is not all of it. */
export interface Said {
  readonly description: string;
  readonly isCut: boolean;
}

const KEY = /^description[ \t]*:/u;

const IS_MARKED = /^["'>|]/u;

const COMMENT = /(?:^|\s)#.*$/u;

const HIGH_SURROGATE = /[\uD800-\uDBFF]$/u;

const Head = Schema.Struct({ description: Schema.String });

const startOf = (text: string, most: number) =>
  text.slice(0, most).replace(HIGH_SURROGATE, "");

/** `said` with `most` letters at most. A letter of two halves, such as an emoji, is not split. */
export const saidIn = ({ description, isCut }: Said, most: number) =>
  description.length <= most
    ? { description, isCut }
    : ({ description: startOf(description, most), isCut: true } satisfies Said);

const plain = (lines: readonly string[]) =>
  lines.map((line) => line.replace(COMMENT, "")).join(" ");

const readAsYaml = (block: string) =>
  Result.getOrElse(
    Result.map(
      Result.try(() =>
        Schema.decodeUnknownOption(Head)(Bun.YAML.parse(`${block}\n`))
      ),
      Option.map(({ description }) => description)
    ),
    () => Option.none<string>()
  );

/**
 * What the head of a `SKILL.md` says the skill is for, as one line that may leave the machine, or null
 * where it says nothing.
 * Text that is no YAML, such as `Use this: often`, counts as it stands, since agents read it too.
 */
export const saidBy = (head: readonly string[]) => {
  const at = head.findIndex((line) => KEY.test(line));

  if (at === -1) {
    return null;
  }

  const after = head.slice(at + 1);
  const end = after.findIndex((line) => /^\S/u.test(line));
  const more = end === -1 ? after : after.slice(0, end);
  const first = (head[at] ?? "").replace(KEY, "").trim();

  const text = IS_MARKED.test(first)
    ? Option.getOrElse(
        readAsYaml([`description: ${first}`, ...more].join("\n")),
        () => [first, ...more].join(" ")
      )
    : plain([first, ...more]);

  const description = sendable(text.toWellFormed(), Number.POSITIVE_INFINITY);

  return description === ""
    ? null
    : saidIn({ description, isCut: false }, MOST_DESCRIPTION_CHARS);
};
