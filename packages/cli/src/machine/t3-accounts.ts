import { isDeepStrictEqual } from "node:util";

import { accountHome } from "@devbox/machine/accounts.ts";
import type { AccountToAdd } from "@devbox/machine/accounts.ts";
import { Option, Result, Schema } from "effect";

const INSTANCES = "providerInstances";

const Settings = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);

const Instances = Schema.Record(Schema.String, Schema.Unknown);

const Driven = Schema.Struct({ driver: Schema.String });

/** Why devbox leaves T3 Code's settings alone: they are no JSON object, or `providerInstances` in them is none. */
export class NotSettings extends Schema.TaggedError<NotSettings>()(
  "NotSettings",
  {}
) {
  override get message() {
    return "T3 Code's settings are not the JSON devbox knows, so it left them alone";
  }
}

const instanceOf = ({ color, driver, id, name }: AccountToAdd) => {
  const named = { driver, displayName: name };
  const signsIn = { enabled: true, config: { homePath: accountHome(id) } };

  return color === undefined
    ? { ...named, ...signsIn }
    : { ...named, accentColor: color, ...signsIn };
};

const settingsIn = (text: string) =>
  Option.flatMap(Schema.decodeUnknownOption(Settings)(text), (settings) =>
    Option.map(
      Schema.decodeUnknownOption(Instances)(
        Object.hasOwn(settings, INSTANCES) ? settings[INSTANCES] : {}
      ),
      (instances) => ({ instances, settings })
    )
  );

/**
 * The accounts T3 Code's settings hold, by id in lower case, each with its id as written and its
 * driver, or null where the settings say none. Two ids that differ only in case are two accounts to
 * T3 Code and may be one folder on disk.
 */
export const accountsIn = (text: string) =>
  Result.fromOption(
    Option.map(
      settingsIn(text),
      ({ instances }) =>
        new Map(
          Object.entries(instances).map(([id, instance]) => [
            id.toLowerCase(),
            {
              id,
              driver: Option.match(
                Schema.decodeUnknownOption(Driven)(instance),
                { onNone: () => null, onSome: ({ driver }) => driver }
              ),
            },
          ])
        )
    ),
    () => new NotSettings()
  );

const TOKEN = /"(?:[^"\\]|\\.)*"|[{}[\],:]/gu;

interface Place {
  readonly at: number;
  readonly isEmpty: boolean;
}

const objectsIn = (text: string) => {
  let depth = 0;
  let key: string | null = null;
  let end = 0;
  let inside: number | null = null;
  let instances: Place | null = null;
  let whole: Place = { at: 0, isEmpty: true };

  for (const { 0: token, index } of text.matchAll(TOKEN)) {
    const isTop = depth === 1;

    if (token === "{" || token === "[") {
      depth += 1;

      if (isTop && key === INSTANCES) {
        inside = index + 1;
      }
    } else if (token === "}" || token === "]") {
      depth -= 1;
      const before = text.slice(0, index).trimEnd().length;

      if (depth === 1 && inside !== null) {
        instances = { at: before, isEmpty: before === inside };
        inside = null;
      }

      if (depth === 0) {
        whole = { at: before, isEmpty: before === end };
      }
    } else if (isTop && token === ":") {
      key = String(JSON.parse(text.slice(end, index)));
    }

    if (depth === 1 && (token === "{" || token === ",")) {
      end = index + 1;
    }
  }

  return { instances, whole };
};

const membersIn = (json: string, indent: string) =>
  json.slice(1, -1).trim().replaceAll("\n", `\n${indent}`);

const inserted = (
  text: string,
  { at, isEmpty }: Place,
  members: string,
  indent: string
) =>
  `${text.slice(0, at)}${isEmpty ? "" : ","}\n${indent}${members}${
    isEmpty ? `\n${indent.slice(2)}` : ""
  }${text.slice(at)}`;

/**
 * `text`, T3 Code's settings, with an account for each of `accounts` whose id it does not hold in any
 * case. Every other byte stays, so no key moves and nothing a newer T3 Code keeps there is lost. It is
 * the same text when all of them are there.
 */
export const withAccounts = (
  text: string,
  accounts: readonly AccountToAdd[]
) => {
  const found = settingsIn(text);

  if (Option.isNone(found)) {
    return Result.fail(new NotSettings());
  }

  const { instances, settings } = found.value;
  const taken = new Set(Object.keys(instances).map((id) => id.toLowerCase()));
  const missing = accounts.filter(({ id }) => !taken.has(id.toLowerCase()));

  if (missing.length === 0) {
    return Result.succeed(text);
  }

  const added = Object.fromEntries(
    missing.map((account) => [account.id, instanceOf(account)])
  );

  const { instances: place, whole } = objectsIn(text);

  const next =
    place === null
      ? inserted(
          text,
          whole,
          membersIn(JSON.stringify({ [INSTANCES]: added }, null, 2), ""),
          "  "
        )
      : inserted(
          text,
          place,
          membersIn(JSON.stringify(added, null, 2), "  "),
          "    "
        );

  const written = Schema.decodeUnknownOption(Settings)(next);

  const wanted = {
    ...settings,
    [INSTANCES]: { ...instances, ...added },
  };

  return Option.exists(written, (now) => isDeepStrictEqual(now, wanted))
    ? Result.succeed(next)
    : Result.fail(new NotSettings());
};

/** T3 Code's settings where it has none yet, with only `accounts` in them. */
export const settingsWith = (accounts: readonly AccountToAdd[]) =>
  `${JSON.stringify(
    {
      [INSTANCES]: Object.fromEntries(
        accounts.map((account) => [account.id, instanceOf(account)])
      ),
    },
    null,
    2
  )}\n`;
