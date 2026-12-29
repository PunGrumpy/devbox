import { readToml } from "@/lib/toml";

import {
  SECRET_BELONGS,
  secretsIn,
  textTrouble,
} from "../../../packages/machine/src/dotfiles";

/** Something about a file that a person has to answer, or should know, before it is saved. */
export interface Found {
  /** Whether a save is refused with it, and not only asked about. */
  readonly isStop: boolean;
  /** Whether the person can say that it is no secret. */
  readonly isAsked: boolean;
  readonly line: number | null;
  readonly says: string;
  readonly why: string;
}

const HIDDEN = /[\p{Cf}\p{Zl}\p{Zp}]|[^\P{Cc}\t\r]/u;

const capital = (text: string) =>
  text.slice(0, 1).toUpperCase() + text.slice(1);

interface Checking {
  /** The lines the person said are no secret. */
  readonly fine: readonly string[];
  readonly path: string;
  readonly text: string;
  /** What the version they started from says there, whose lines nobody is asked about again. */
  readonly was: string | undefined;
}

/** What is wrong with a file, or looks it, the worst first. */
export const checkFile = ({ fine, path, text, was }: Checking) => {
  const unfit = textTrouble(text);

  if (unfit !== null) {
    return [
      {
        isAsked: false,
        isStop: true,
        line: null,
        says: `${capital(unfit)}.`,
        why: "A set cannot hold it.",
      },
    ] satisfies Found[];
  }

  const lines = text.split("\n");
  const said = new Set(fine);

  const secrets = secretsIn(text, was).flatMap(({ kind, line, sure }) =>
    !sure && said.has(lines[line - 1] ?? "")
      ? []
      : [
          {
            line,
            isAsked: !sure,
            isStop: true,
            says: sure
              ? `Line ${line} holds ${kind}.`
              : `Line ${line} looks like a secret: ${kind}.`,
            why: `A set never holds one. ${SECRET_BELONGS}.`,
          } satisfies Found,
        ]
  );

  const wrong = path.endsWith(".toml") ? readToml(text).trouble : null;
  const hidden = lines.findIndex((line) => HIDDEN.test(line));

  return [
    ...secrets.toSorted((a, b) => Number(a.isAsked) - Number(b.isAsked)),
    ...(wrong === null
      ? []
      : [
          {
            isAsked: false,
            isStop: false,
            line: wrong,
            says: `Line ${wrong} is not right.`,
            why: "What reads this file leaves all of it out until it is.",
          } satisfies Found,
        ]),
    ...(hidden === -1 || was?.split("\n").includes(lines[hidden] ?? "") === true
      ? []
      : [
          {
            isAsked: false,
            isStop: false,
            line: hidden + 1,
            says: `Line ${hidden + 1} has a character that does not show.`,
            why: "Take it out unless you know what it is for.",
          } satisfies Found,
        ]),
  ] satisfies Found[];
};
