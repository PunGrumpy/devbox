import { randomBytes } from "node:crypto";

import { Option, Schema } from "effect";

import { urlDigest } from "./digest.ts";

/** Text the hub keeps under a key, such as a Durable Object's storage. */
export interface Kv {
  readonly get: (key: string) => string | undefined;
  readonly put: (key: string, value: string) => void;
  readonly delete: (key: string) => void;
  /** Every key with the prefix and its text, as they are now, so a caller can delete as it goes. */
  readonly list: (prefix: string) => readonly (readonly [string, string])[];
}

const JOIN = "join:";

/** What the key of each machine whose inventories the hub passes over starts with. */
export const HOST_PASSED_OVER = "host-passed-over:";

const READ_ONCE: ReadonlySet<string> = new Set([JOIN, HOST_PASSED_OVER]);

/**
 * `kv`, which reads the join tokens and the machines whose inventories it passes over once, and
 * either again only after one of them is written or deleted, for a hub that alone writes to it. Every
 * frame and every poll of the page asks for both, and each one read is a row Cloudflare counts.
 * `reread` is for when writes were taken back.
 */
export const listsOnce = (kv: Kv) => {
  const lists = new Map<string, ReturnType<Kv["list"]>>();

  const reread = () => {
    lists.clear();
  };

  const written = (key: string) => {
    for (const prefix of READ_ONCE) {
      if (key.startsWith(prefix)) {
        lists.delete(prefix);
      }
    }
  };

  return {
    reread,
    kv: {
      get: kv.get,
      put: (key, value) => {
        written(key);
        kv.put(key, value);
      },
      delete: (key) => {
        written(key);
        kv.delete(key);
      },
      list: (prefix) => {
        const list = lists.get(prefix) ?? kv.list(prefix);

        if (READ_ONCE.has(prefix)) {
          lists.set(prefix, list);
        }

        return list;
      },
    } satisfies Kv,
  };
};

/** How long a one-time code can be exchanged for a join token. */
export const CODE_MS = 10 * 60 * 1000;

/** A machine's name as Tailscale and the page write it. */
export const MachineName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/u))
);

const Pending = Schema.fromJsonString(
  Schema.Struct({ name: MachineName, expiresAt: Schema.Number })
);

const CODE = "code:";
const UNDIALED = "undialed:";

const undialedKey = (name: string) => `${UNDIALED}${name.toLowerCase()}`;

const secret = (bytes: number) => randomBytes(bytes).toString("base64url");

const pending = (text: string) => Schema.decodeUnknownOption(Pending)(text);

/**
 * A one-time code that `take` exchanges for a join token for `name`, until it expires. Codes
 * that have expired are dropped. Only a hash of the code is kept.
 */
export const enroll = (kv: Kv, name: string, now: number) => {
  for (const [key, text] of kv.list(CODE)) {
    if (
      Option.match(pending(text), {
        onNone: () => true,
        onSome: (p) => p.expiresAt <= now,
      })
    ) {
      kv.delete(key);
    }
  }

  const code = secret(16);
  const expiresAt = now + CODE_MS;
  kv.put(
    `${CODE}${urlDigest(code)}`,
    Schema.encodeSync(Pending)({ name, expiresAt })
  );

  return { code, expiresAt };
};

/** What a good code gives: the machine it was made for, its join token, and the name it left. */
export interface Taken {
  readonly name: string;
  readonly token: string;
  /** The other name the replaced token still held, which the hub then forgets. */
  readonly left: Option.Option<string>;
}

/**
 * The join token for the machine a code was made for, once. The code is spent whether or not it
 * had expired, and a token the machine held before stops working. Only a hash of the token is
 * kept. `replaces` is the token the machine asking holds now, if it says, and a good code stops that
 * one too. Only the code decides the name, so a token never takes another machine's.
 */
export const take = (kv: Kv, code: string, now: number, replaces?: string) => {
  const key = `${CODE}${urlDigest(code)}`;
  const found = Option.flatMap(Option.fromNullishOr(kv.get(key)), pending);
  kv.delete(key);

  return Option.flatMap(found, ({ name, expiresAt }) => {
    if (expiresAt <= now) {
      return Option.none<Taken>();
    }

    for (const [joined, holder] of kv.list(JOIN)) {
      if (holder.toLowerCase() === name.toLowerCase()) {
        kv.delete(joined);
      }
    }

    const left =
      replaces === undefined ? Option.none<string>() : joined(kv, replaces);

    if (replaces !== undefined) {
      kv.delete(`${JOIN}${urlDigest(replaces)}`);
    }

    const token = secret(32);
    kv.put(`${JOIN}${urlDigest(token)}`, name);
    kv.put(undialedKey(name), "");

    return Option.some({ name, token, left });
  });
};

/**
 * Stops every join token given to `name`, and every code made for it that is not yet taken, so the
 * machine cannot open a socket again until the page makes it a new code.
 */
export const revoke = (kv: Kv, name: string) => {
  const same = (holder: string) => holder.toLowerCase() === name.toLowerCase();
  kv.delete(undialedKey(name));

  for (const [joinKey, holder] of kv.list(JOIN)) {
    if (same(holder)) {
      kv.delete(joinKey);
    }
  }

  for (const [codeKey, text] of kv.list(CODE)) {
    if (Option.exists(pending(text), (p) => same(p.name))) {
      kv.delete(codeKey);
    }
  }
};

/**
 * Whether this is the first dial of `name` with the token it was given last. Until then the socket of
 * the agent before it is open, and can send the hub that agent's inventory again.
 */
export const isFirstDial = (kv: Kv, name: string) => {
  const first = kv.get(undialedKey(name)) !== undefined;
  kv.delete(undialedKey(name));

  return first;
};

/**
 * Those of `sockets` whose machine still holds a join token. A machine the hub forgot holds none,
 * and its socket can stay open a moment longer, so what that socket says no longer counts.
 */
export const stillJoined = <A extends { readonly name: string }>(
  kv: Kv,
  sockets: readonly A[]
) => {
  const holders = new Set(
    kv.list(JOIN).map(([, holder]) => holder.toLowerCase())
  );

  return sockets.filter(({ name }) => holders.has(name.toLowerCase()));
};

/** The machine a join token was given to, if it still holds. */
export const joined = (kv: Kv, token: string) =>
  Option.fromNullishOr(kv.get(`${JOIN}${urlDigest(token)}`));
