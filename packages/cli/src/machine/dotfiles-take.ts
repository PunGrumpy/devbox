import { lookup } from "node:dns/promises";

import {
  hashOf,
  manifestOf,
  nameTrouble,
  setTroubles,
  troubleText,
  visible,
} from "@devbox/machine/dotfiles.ts";
import { UsageError } from "@devbox/machine/errors.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { PublicKey } from "@devbox/machine/signed.ts";
import { Context, Effect, Option, Schema } from "effect";

import { DotfilesFailed } from "./dotfiles-writer.ts";

/** Finds the addresses of a host, which a test takes the place of. */
export const Lookup = Context.Reference<
  (host: string) => Promise<readonly string[]>
>("devbox/machine/Lookup", {
  defaultValue: () => async (host) => {
    const found = await lookup(host, { all: true });

    return found.map(({ address }) => address);
  },
});

const isOwn = (address: string) =>
  address === "::1" || /^127(?:\.\d{1,3}){3}$/u.test(address);

const isOnTailnet = (address: string) => {
  const second = /^100\.(?<second>\d{1,3})(?:\.\d{1,3}){2}$/u.exec(address)
    ?.groups?.second;

  return second !== undefined && Number(second) >= 64 && Number(second) <= 127;
};

const EXAMPLE = "https://hub.example.com";

const wrong = (message: string, hint: string) =>
  new UsageError({ hint, message });

const urlOf = (text: string) =>
  Effect.gen(function* () {
    const url = URL.canParse(text) ? new URL(text) : null;

    if (url === null || !["http:", "https:"].includes(url.protocol)) {
      return yield* wrong(
        "that is not the address of a hub",
        `it looks like ${EXAMPLE}`
      );
    }

    if (url.username !== "" || url.password !== "") {
      return yield* wrong(
        "the address of a hub has no name and no password in it",
        `it looks like ${EXAMPLE}`
      );
    }

    if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
      return yield* wrong(
        "an address with a path is not a hub's",
        `devbox takes dotfiles from a hub alone, by an address such as ${EXAMPLE}. It does not take them from a Git repo yet`
      );
    }

    return url;
  });

/** A hub as a person writes it, and the address to dial for it. */
export interface HubAt {
  readonly origin: string;
  readonly dial: string;
  readonly host: string;
}

/**
 * The hub at `text`: any over https, and one over plain http only on this machine or on its tailnet,
 * where WireGuard encrypts the way. It is dialed at the very address that was looked up, so a name that
 * answers with another one later leads nowhere else.
 */
export const hubAt = (text: string) =>
  Effect.gen(function* () {
    const url = yield* urlOf(text);
    const { host, origin } = url;

    if (url.protocol === "https:") {
      return { host, origin, dial: origin } satisfies HubAt;
    }

    const find = yield* Lookup;
    const name = url.hostname.replaceAll(/[[\]]/gu, "");

    const found = yield* Effect.tryPromise(async () => await find(name)).pipe(
      Effect.orElseSucceed(() => [])
    );

    const address = found.find((each) => isOwn(each) || isOnTailnet(each));

    if (address === undefined) {
      return yield* wrong(
        `${origin} is not on this machine and not on its tailnet, so what it sends could be read and changed on the way`,
        "take the hub's https address"
      );
    }

    url.hostname = address.includes(":") ? `[${address}]` : address;

    return { host, origin, dial: url.origin } satisfies HubAt;
  });

const Taken = Schema.fromJsonString(
  Schema.Struct({
    hub: Schema.NullOr(PublicKey),
    id: Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,40}$/u)),
    name: Schema.String,
    n: Schema.Int.check(Schema.isGreaterThan(0)),
    hash: Schema.String,
    agents: Schema.Array(Schema.String),
    skills: Schema.Array(Schema.String),
    tools: Schema.Array(Schema.String),
    files: Schema.Array(
      Schema.Struct({
        path: Schema.String,
        runs: Schema.Boolean,
        text: Schema.String,
      })
    ),
  })
);

export type Taken = typeof Taken.Type;

const Refused = Schema.fromJsonString(Schema.Struct({ error: Schema.String }));

const MOST_WORDS = 300;

const TAKE_MS = 60_000;

const MOST_BYTES = 8 * 1024 * 1024;

const MOST_TROUBLES = 5;

const NOTHING_CHANGED = "Nothing changed on this machine";

const failed = (message: string, hint?: string) =>
  new DotfilesFailed({ hint, message });

const checked = (taken: Taken) =>
  Effect.gen(function* () {
    const { files, hash, id: _id, n: _n, name, hub: _hub, ...lists } = taken;
    const set = { ...lists, files };
    const troubles = setTroubles(set);
    const [first] = troubles;

    if (first !== undefined || nameTrouble(name) !== null) {
      const words = troubles.slice(0, MOST_TROUBLES).map(troubleText);

      return yield* failed(
        `this machine does not take that set: ${words.join("; ") || nameTrouble(name)}`,
        NOTHING_CHANGED
      );
    }

    const got = yield* Effect.promise(
      async () => await hashOf(await manifestOf(set))
    );

    return got === hash
      ? taken
      : yield* failed(
          "what the hub sent is not the version it says it is",
          NOTHING_CHANGED
        );
  });

const wordsOf = (body: string) =>
  Option.match(Schema.decodeUnknownOption(Refused)(body), {
    onNone: () => null,
    onSome: ({ error }) => visible(error.slice(0, MOST_WORDS)),
  });

/**
 * The version that `code` gives, once, from the hub. The machine checks it again by itself: its hash,
 * its limits, each path, and each line for a key.
 */
export const takeFrom = (hub: HubAt, code: string) =>
  Effect.gen(function* () {
    const http = yield* Http;
    const { hostname } = yield* Host;

    const answer = yield* http.request(
      `${hub.dial}/api/dotfiles/take`,
      {
        method: "POST",
        headers: { "content-type": "application/json", host: hub.host },
        body: JSON.stringify({ code, machine: hostname }),
        mostBytes: MOST_BYTES,
      },
      TAKE_MS
    );

    if (Option.isNone(answer)) {
      return yield* failed(
        `${hub.origin} did not answer`,
        `${NOTHING_CHANGED}. Make a new code on the hub's page, since this one may be spent`
      );
    }

    const { body, status } = answer.value;

    if (status !== 200) {
      const said = status === 403 || status >= 500 ? wordsOf(body) : null;

      return yield* failed(
        said === null
          ? `${hub.origin} answered ${status}, which is no hub that keeps dotfiles`
          : `the hub says: ${said}`,
        said === null
          ? "update the hub if it is one, and take a new line from its page"
          : NOTHING_CHANGED
      );
    }

    const taken = Schema.decodeUnknownOption(Taken)(body);

    return yield* Option.match(taken, {
      onNone: () =>
        Effect.fail(
          failed(
            "devbox cannot read what the hub sent",
            `${NOTHING_CHANGED}. \`devbox update\` may help, where the hub is newer than this devbox`
          )
        ),
      onSome: checked,
    });
  });
