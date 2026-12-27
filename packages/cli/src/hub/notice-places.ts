import { Clock, Effect, Option, Schema } from "effect";

import { post, sendOne } from "./notify.ts";
import type { Sql } from "./record.ts";
import type { Sealer } from "./sealed.ts";
import type { Notice } from "./watch.ts";

export const KINDS = [
  "machines",
  "projects",
  "backups",
  "usage",
  "services",
  "programs",
] as const;

const Kind = Schema.Literals(KINDS);

export const Kinds = Schema.NonEmptyArray(Kind).pipe(
  Schema.check(Schema.isUnique())
);

const KIND_OF = {
  backup: "backups",
  change: "machines",
  program: "programs",
  project: "projects",
  reminder: "machines",
  unit: "services",
  unsaved: "every",
  usage: "usage",
} satisfies Record<Notice["kind"], typeof Kind.Type | "every">;

const Service = Schema.Literals(["slack", "discord", "ntfy", "webhook"]);

type Service = typeof Service.Type;

const SERVICE_AT: ReadonlyMap<string, Service> = new Map([
  ["discord.com", "discord"],
  ["discordapp.com", "discord"],
  ["hooks.slack.com", "slack"],
  ["ntfy.sh", "ntfy"],
]);

const LABEL = {
  discord: "Discord",
  ntfy: "ntfy",
  slack: "Slack",
  webhook: "The other side",
} satisfies Record<Service, string>;

const Row = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  service: Service,
  host: Schema.String,
  kinds: Schema.fromJsonString(Kinds),
  addedBy: Schema.String,
  addedAt: Schema.Number,
  sentAt: Schema.NullOr(Schema.Number),
  trouble: Schema.NullOr(Schema.String),
});

const Held = Schema.Struct({ ...Row.fields, address: Schema.String });

export type NoticePlace = typeof Held.Type;

export interface Wanted {
  readonly name: string;
  readonly kinds: typeof Kinds.Type;
}

/** How a hub keeps an address in its storage. */
export interface Vault {
  readonly seal: (address: string) => Promise<string>;
  readonly open: (sealed: string) => Promise<Option.Option<string>>;
}

/** For a machine, whose database only its owner reads. */
export const PLAIN: Vault = {
  open: async (sealed) => await Promise.resolve(Option.some(sealed)),
  seal: async (address) => await Promise.resolve(address),
};

const SEALED_AS = "notice-place";

export const vaultOf = (sealer: Option.Option<Sealer>) =>
  Option.map(
    sealer,
    ({ open, seal }) =>
      ({
        open: async (sealed) => await open(SEALED_AS, sealed),
        seal: async (address) => await seal(SEALED_AS, address),
      }) satisfies Vault
  );

const TABLE = `CREATE TABLE IF NOT EXISTS notice_places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  address TEXT NOT NULL,
  service TEXT NOT NULL,
  host TEXT NOT NULL,
  kinds TEXT NOT NULL,
  added_by TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  sent_at INTEGER,
  trouble TEXT
)`;

const COLUMNS =
  "CAST(id AS TEXT) AS id, name, address, service, host, kinds, added_by AS addedBy, added_at AS addedAt, sent_at AS sentAt, trouble";

const Rows = Schema.Array(Held);

/** An address a test has reached, what the vault made of it, and when the test arrived. */
export interface Aimed {
  readonly at: number;
  readonly sealed: string;
  readonly url: URL;
}

/** Each throws when the hub's database does not answer. */
export interface NoticePlaces {
  /** None on a hub with nothing to seal an address with. */
  readonly vault: Option.Option<Vault>;
  readonly all: () => readonly NoticePlace[];
  readonly find: (id: string) => Option.Option<NoticePlace>;
  /** None when another place has the name. */
  readonly add: (
    wanted: Wanted,
    aimed: Aimed,
    made: { readonly by: string; readonly now: number }
  ) => Option.Option<NoticePlace>;
  /**
   * Keeps its address when `aimed` is null. None when it is gone, or another place has the name.
   */
  readonly change: (
    id: string,
    wanted: Wanted,
    aimed: Aimed | null
  ) => Option.Option<NoticePlace>;
  /** Notes how a send that ended `at` went. None when the place is gone, or has another address. */
  readonly met: (
    place: NoticePlace,
    trouble: string | null,
    at: number
  ) => Option.Option<NoticePlace>;
  readonly remove: (id: string) => Option.Option<NoticePlace>;
}

const aimedAt = ({ sealed, url }: Aimed) =>
  [sealed, SERVICE_AT.get(url.hostname) ?? "webhook", url.host] as const;

export const noticePlacesIn = (sql: Sql, vault: Option.Option<Vault>) => {
  let isMade = false;

  const asking = (...asked: Parameters<Sql>) => {
    if (!isMade) {
      sql(TABLE);
      isMade = true;
    }

    return Schema.decodeUnknownSync(Rows)(sql(...asked));
  };

  const one = (...asked: Parameters<Sql>) =>
    Option.fromUndefinedOr(asking(...asked).at(0));

  return {
    vault,
    all: () =>
      asking(`SELECT ${COLUMNS} FROM notice_places ORDER BY notice_places.id`),
    find: (id) => one(`SELECT ${COLUMNS} FROM notice_places WHERE id = ?`, id),
    add: ({ kinds, name }, aimed, { by, now }) =>
      one(
        `INSERT INTO notice_places (name, kinds, address, service, host, added_by, added_at, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING ${COLUMNS}`,
        name,
        JSON.stringify(kinds),
        ...aimedAt(aimed),
        by,
        now,
        aimed.at
      ),
    change: (id, { kinds, name }, aimed) =>
      one(
        `UPDATE OR IGNORE notice_places SET name = ?, kinds = ?${aimed === null ? "" : ", address = ?, service = ?, host = ?, sent_at = ?, trouble = NULL"} WHERE id = ? RETURNING ${COLUMNS}`,
        name,
        JSON.stringify(kinds),
        ...(aimed === null ? [] : [...aimedAt(aimed), aimed.at]),
        id
      ),
    met: ({ address, id }, trouble, at) =>
      one(
        `UPDATE notice_places SET sent_at = ?, trouble = ? WHERE id = ? AND address = ? RETURNING ${COLUMNS}`,
        at,
        trouble,
        id,
        address
      ),
    remove: (id) =>
      one(`DELETE FROM notice_places WHERE id = ? RETURNING ${COLUMNS}`, id),
  } satisfies NoticePlaces;
};

const GONE: ReadonlySet<number> = new Set([401, 403, 404, 410]);

const troubleOf = (service: Service, status: number | null) => {
  const label = LABEL[service];

  if (status === null) {
    return `${label} did not answer.`;
  }

  return GONE.has(status)
    ? `${label} does not take notices at this address (${status}). Make a new webhook there and put its address here.`
    : `${label} answered ${status}.`;
};

export const NOT_OPENED =
  "The hub can no longer read this address. Put it in again.";

const TEST = "This is a test from your devbox hub. Its notices come here.";

/** What went wrong with one test, or null when it arrived. */
export const tried = (url: URL) =>
  Effect.match(post(url, { headers: {}, signing: null, text: TEST }), {
    onFailure: (status) =>
      troubleOf(SERVICE_AT.get(url.hostname) ?? "webhook", status),
    onSuccess: () => null,
  });

/** None when the hub has no key, or not the one that sealed the address. */
export const opened = (places: NoticePlaces, { address }: NoticePlace) =>
  Option.match(places.vault, {
    onNone: () => Effect.succeedNone,
    onSome: ({ open }) =>
      Effect.map(
        Effect.promise(async () => await open(address)),
        Option.map((text) => new URL(text))
      ),
  });

export const NOT_READ =
  "the hub could not read the places its notices go, so none was sent there";

const PLACES_AT_ONCE = 5;

const tellOne = (
  places: NoticePlaces,
  place: NoticePlace,
  notices: readonly Notice[]
) =>
  Effect.gen(function* () {
    const wanted = notices.filter(({ kind }) => {
      const named = KIND_OF[kind];

      return named === "every" || place.kinds.includes(named);
    });

    if (wanted.length === 0) {
      return;
    }

    const url = yield* opened(places, place);

    const troubles = Option.isNone(url)
      ? [NOT_OPENED]
      : yield* Effect.forEach(wanted, (notice) =>
          Effect.match(sendOne({ key: null, url: url.value }, notice), {
            onFailure: (status) => troubleOf(place.service, status),
            onSuccess: () => null,
          })
        );

    const trouble = troubles.find((each) => each !== null) ?? null;
    const at = yield* Clock.currentTimeMillis;

    yield* Effect.try(() => places.met(place, trouble, at));
  }).pipe(Effect.ignore);

/**
 * Sends each notice to the places that want its kind, and saves on each the first trouble it met.
 * Says whether the hub could read its places. Cloudflare lets six requests wait at once, so this
 * keeps under it: one that waits its turn there would use up its time to answer.
 */
export const tellPlaces = (places: NoticePlaces, notices: readonly Notice[]) =>
  Effect.gen(function* () {
    const all = yield* Effect.try(places.all);

    yield* Effect.forEach(all, (place) => tellOne(places, place, notices), {
      concurrency: PLACES_AT_ONCE,
      discard: true,
    });
  }).pipe(Effect.isSuccess);
