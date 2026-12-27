import { Clock, Effect, Option, Result, Schema } from "effect";

import { json, refuse, sentIn } from "./login.ts";
import type { HubRequest, Reply } from "./login.ts";
import { Kinds, KINDS, NOT_OPENED, opened, tried } from "./notice-places.ts";
import type {
  Aimed,
  NoticePlace,
  NoticePlaces,
  Wanted,
} from "./notice-places.ts";
import type { Change } from "./record.ts";
import { NO_STORE_KEY } from "./sealed.ts";

export const NOTICE_PLACES_PATH = "/api/notice-places";

const ONE_PATH = /^\/api\/notice-places\/(?<id>[^/]+)$/u;

const TEST_PATH = /^\/api\/notice-places\/(?<id>[^/]+)\/test$/u;

export const isNoticePlaces = (pathname: string) =>
  pathname === NOTICE_PLACES_PATH ||
  ONE_PATH.test(pathname) ||
  TEST_PATH.test(pathname);

export const MAX_NOTICE_PLACES_BYTES = 8 * 1024;

const MAX_PLACES = 20;
const MAX_ADDRESS = 2048;

const PlaceId = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[1-9]\d{0,14}$/u))
);

const isAddress = (text: string) => {
  const url = URL.parse(text);

  return (
    url !== null &&
    ["http:", "https:"].includes(url.protocol) &&
    `${url.username}${url.password}` === ""
  );
};

const Name = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^(?!\s)[^\p{Cc}/]{1,60}(?<!\s)$/u),
    Schema.makeFilter((text) => !isAddress(text), { expected: "a name" })
  )
);

const Address = Schema.String.pipe(
  Schema.check(
    Schema.isMaxLength(MAX_ADDRESS),
    Schema.makeFilter(isAddress, { expected: "a web address" })
  )
);

export type NoticePlaceChange =
  | ({ readonly ask: "add-notice-place"; readonly address: string } & Wanted)
  | ({
      readonly ask: "change-notice-place";
      readonly id: string;
      /** Undefined to keep the one it has. */
      readonly address?: string | undefined;
    } & Wanted)
  | { readonly ask: "test-notice-place"; readonly id: string }
  | { readonly ask: "remove-notice-place"; readonly id: string };

export type NoticePlacesAsk =
  | NoticePlaceChange
  | { readonly ask: "notice-places" };

const CHANGES: ReadonlySet<string> = new Set<NoticePlaceChange["ask"]>([
  "add-notice-place",
  "change-notice-place",
  "remove-notice-place",
  "test-notice-place",
]);

export const isNoticePlaceChange = (asked: {
  readonly ask: string;
}): asked is NoticePlaceChange => CHANGES.has(asked.ask);

const Adding = Schema.fromJsonString(
  Schema.Struct({ name: Name, kinds: Kinds, address: Address })
);

const Changing = Schema.fromJsonString(
  Schema.Struct({
    name: Name,
    kinds: Kinds,
    address: Schema.optionalKey(Address),
  })
);

const idIn = Schema.decodeUnknownOption(PlaceId);

const NO_PLACE = refuse(
  404,
  "This hub sends notices to no place with that id."
);

const KIND_NAMES = KINDS.map((kind) => JSON.stringify(kind)).join(", ");

const WANTED = `"name": "<name>", "kinds": [<one or more of ${KIND_NAMES}>]`;

const ADDRESS =
  "The address starts with https:// or http:// and holds no login. A name takes up to 60 characters. It is no address and holds no /, since everyone who uses this hub sees it.";

const listAsk = (request: HubRequest) => {
  if (request.method === "GET") {
    return { ask: "notice-places" } satisfies NoticePlacesAsk;
  }

  if (request.method !== "POST") {
    return refuse(405, "Use GET or POST.", { allow: "GET, POST" });
  }

  return Result.match(
    sentIn(
      request,
      Adding,
      `Send {${WANTED}, "address": "<webhook address>"}. ${ADDRESS}`
    ),
    {
      onFailure: (refused) => refused,
      onSuccess: (sent) =>
        ({ ...sent, ask: "add-notice-place" }) satisfies NoticePlacesAsk,
    }
  );
};

const testAsk = ({ method }: HubRequest, raw: string) => {
  if (method !== "POST") {
    return refuse(405, "Use POST.", { allow: "POST" });
  }

  return Option.match(idIn(raw), {
    onNone: () => NO_PLACE,
    onSome: (id) =>
      ({ id, ask: "test-notice-place" }) satisfies NoticePlacesAsk,
  });
};

const oneAsk = (request: HubRequest, raw: string) => {
  const { method } = request;

  if (method !== "PUT" && method !== "DELETE") {
    return refuse(405, "Use PUT or DELETE.", { allow: "PUT, DELETE" });
  }

  const known = idIn(raw);

  if (Option.isNone(known)) {
    return NO_PLACE;
  }

  const id = known.value;

  if (method === "DELETE") {
    return { id, ask: "remove-notice-place" } satisfies NoticePlacesAsk;
  }

  return Result.match(
    sentIn(
      request,
      Changing,
      `Send {${WANTED}}, with "address" to give it another one. ${ADDRESS}`
    ),
    {
      onFailure: (refused) => refused,
      onSuccess: (sent) =>
        ({ ...sent, id, ask: "change-notice-place" }) satisfies NoticePlacesAsk,
    }
  );
};

export const noticePlacesAsk = (request: HubRequest) => {
  const { pathname } = new URL(request.url, "http://hub");
  const id = ONE_PATH.exec(pathname)?.groups?.id;
  const tested = TEST_PATH.exec(pathname)?.groups?.id;

  if (tested !== undefined) {
    return testAsk(request, tested);
  }

  return id === undefined ? listAsk(request) : oneAsk(request, id);
};

const shown = ({
  addedAt,
  addedBy,
  host,
  id,
  kinds,
  name,
  sentAt,
  service,
  trouble,
}: NoticePlace) => ({
  id,
  name,
  service,
  host,
  kinds,
  addedBy,
  addedAt: new Date(addedAt).toISOString(),
  last:
    sentAt === null ? null : { trouble, at: new Date(sentAt).toISOString() },
});

const NOT_SAVED = refuse(
  503,
  "The hub could not read or save where its notices go. Its disk may be full."
);

const FULL = refuse(
  409,
  `This hub sends notices to ${MAX_PLACES} places at most. Remove one first.`
);

const nameTaken = (name: string) =>
  refuse(
    409,
    `This hub sends notices to a place named ${name} already. Pick another name.`
  );

const NOT_SENT = 422;

const aimAt = (places: NoticePlaces, address: string) =>
  Effect.gen(function* () {
    if (Option.isNone(places.vault)) {
      return yield* Effect.fail(refuse(503, NO_STORE_KEY));
    }

    const { seal } = places.vault.value;
    const url = new URL(address);
    const trouble = yield* tried(url);

    if (trouble !== null) {
      return yield* Effect.fail(
        refuse(NOT_SENT, `${trouble} Nothing was saved.`)
      );
    }

    return {
      url,
      at: yield* Clock.currentTimeMillis,
      sealed: yield* Effect.promise(async () => await seal(url.href)),
    } satisfies Aimed;
  });

const found = (places: NoticePlaces, id: string) =>
  Effect.flatMap(
    Effect.try({ catch: () => NOT_SAVED, try: () => places.find(id) }),
    Option.match({
      onNone: () => Effect.fail(NO_PLACE),
      onSome: (place) => Effect.succeed(place),
    })
  );

const isTaken = (places: readonly NoticePlace[], name: string) =>
  places.some((place) => place.name.toLowerCase() === name.toLowerCase());

const blockAdd = (places: NoticePlaces, name: string) => {
  const all = places.all();

  if (all.length >= MAX_PLACES) {
    return FULL;
  }

  return isTaken(all, name) ? nameTaken(name) : null;
};

const blockChange = (places: NoticePlaces, id: string, name: string) => {
  const all = places.all();
  const others = all.filter((place) => place.id !== id);

  if (others.length === all.length) {
    return NO_PLACE;
  }

  return isTaken(others, name) ? nameTaken(name) : null;
};

const allowed = (block: () => Reply | null) =>
  Effect.flatMap(
    Effect.try({ catch: () => NOT_SAVED, try: block }),
    (blocked) => (blocked === null ? Effect.void : Effect.fail(blocked))
  );

const saved = (
  block: () => Reply | null,
  save: () => Option.Option<NoticePlace>,
  name: string
) =>
  Effect.try({
    catch: () => NOT_SAVED,
    try: () =>
      block() ??
      Option.match(save(), {
        onNone: () => nameTaken(name),
        onSome: (place) => json(200, shown(place)),
      }),
  });

interface Asking {
  readonly places: NoticePlaces;
  readonly by: string;
  readonly now: number;
}

const adding = (
  asked: Extract<NoticePlaceChange, { ask: "add-notice-place" }>,
  { by, now, places }: Asking
) =>
  Effect.gen(function* () {
    const block = () => blockAdd(places, asked.name);
    yield* allowed(block);
    const aimed = yield* aimAt(places, asked.address);

    return yield* saved(
      block,
      () => places.add(asked, aimed, { by, now }),
      asked.name
    );
  });

const changing = (
  asked: Extract<NoticePlaceChange, { ask: "change-notice-place" }>,
  places: NoticePlaces
) =>
  Effect.gen(function* () {
    const block = () => blockChange(places, asked.id, asked.name);
    yield* allowed(block);

    const aimed =
      asked.address === undefined ? null : yield* aimAt(places, asked.address);

    return yield* saved(
      block,
      () => places.change(asked.id, asked, aimed),
      asked.name
    );
  });

const testing = (id: string, places: NoticePlaces) =>
  Effect.gen(function* () {
    const place = yield* found(places, id);
    const url = yield* opened(places, place);
    const trouble = Option.isNone(url) ? NOT_OPENED : yield* tried(url.value);
    const at = yield* Clock.currentTimeMillis;

    yield* Effect.try({
      catch: () => NOT_SAVED,
      try: () => places.met(place, trouble, at),
    });

    return json(200, shown(yield* found(places, id)));
  });

const removing = (id: string, places: NoticePlaces) =>
  Effect.try({
    catch: () => NOT_SAVED,
    try: () =>
      Option.match(places.remove(id), {
        onNone: () => NO_PLACE,
        onSome: (place) => json(200, shown(place)),
      }),
  });

const answered = (asked: NoticePlacesAsk, asking: Asking) => {
  const { places } = asking;

  if (asked.ask === "add-notice-place") {
    return adding(asked, asking);
  }

  if (asked.ask === "change-notice-place") {
    return changing(asked, places);
  }

  if (asked.ask === "test-notice-place") {
    return testing(asked.id, places);
  }

  return asked.ask === "remove-notice-place"
    ? removing(asked.id, places)
    : Effect.try({
        catch: () => NOT_SAVED,
        try: () =>
          json(200, {
            canSave: Option.isSome(places.vault),
            places: places.all().map(shown),
          }),
      });
};

/** Checks no role: anyone signed in may read the list, and `recorded` checks a change before this. */
export const answerNoticePlaces = (asked: NoticePlacesAsk, asking: Asking) =>
  answered(asked, asking).pipe(Effect.catch(Effect.succeed));

const nameOf = (asked: NoticePlaceChange, places: NoticePlaces) =>
  "name" in asked
    ? asked.name
    : Option.match(
        Option.flatten(Option.liftThrowable(places.find)(asked.id)),
        {
          onNone: () => asked.id,
          onSome: ({ name }) => name,
        }
      );

export const changeToNoticePlaces = (
  asked: NoticePlaceChange,
  places: NoticePlaces
) => {
  const place = nameOf(asked, places);

  const change: Change = {
    action: asked.ask,
    machine: null,
    about:
      "kinds" in asked ? { place, kinds: asked.kinds.join(",") } : { place },
  };

  return change;
};
