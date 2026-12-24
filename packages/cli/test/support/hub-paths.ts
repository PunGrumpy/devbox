import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { KNOWN_MACHINE } from "./hubs.ts";

const HUB_SOURCE = path.join(import.meta.dir, "../../src/hub");

const LITERAL = /["`](?<named>\/(?:api|mcp)\b[^"`\s]*)["`]/gu;
const PATTERN = /\/\^(?<body>\\\/api\\\/\S*)\$\/u/gu;
const ONE_NAME = /\(\?<\w+>\[\^\/\]\+\)/gu;
const ONE_OF = /\(\?<\w+>(?<words>[a-z|-]+)\)/u;
const PLAIN = /^\/[\w/.-]*$/u;

const eachWord: (pattern: string) => readonly string[] = (pattern) => {
  const words = ONE_OF.exec(pattern)?.groups?.words;

  return words === undefined
    ? [pattern]
    : words
        .split("|")
        .flatMap((word) => eachWord(pattern.replace(ONE_OF, word)));
};

const pathsOf = (pattern: string) =>
  eachWord(pattern.replaceAll("\\/", "/").replaceAll(ONE_NAME, KNOWN_MACHINE));

const pathsIn = (file: string) => {
  const source = readFileSync(path.join(HUB_SOURCE, file), "utf-8");

  const paths = [
    ...[...source.matchAll(LITERAL)].map(({ groups }) => groups?.named ?? ""),
    ...[...source.matchAll(PATTERN)].flatMap(({ groups }) =>
      pathsOf(groups?.body ?? "")
    ),
  ];

  if (
    source.replaceAll(PATTERN, "").includes("\\/api") ||
    !paths.every((each) => PLAIN.test(each))
  ) {
    throw new Error(`hub-paths.ts cannot make a path of each route in ${file}`);
  }

  return paths;
};

const found = readdirSync(HUB_SOURCE).flatMap(pathsIn);

/**
 * Every path under /api/ and /mcp the hub's source names, with a machine's name where one goes. They
 * come from the source, so a route added later is in every test that goes through them.
 */
export const HUB_PATHS: readonly string[] = [...new Set(found)].toSorted();
