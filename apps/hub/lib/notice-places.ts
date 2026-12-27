import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { countText, listed } from "@/lib/count";
import { jsonIn, settle } from "@/lib/ops";
import { WAIT_MS } from "@/lib/wait";

const PATH = "/api/notice-places";

const HTTP_OK = 200;
const HTTP_NOT_SENT = 422;
const HTTP_UNAVAILABLE = 503;

/** What a place can hear about, in the order the page offers it. */
export const NOTICE_KINDS = [
  "machines",
  "projects",
  "backups",
  "usage",
  "services",
  "programs",
] as const;

export type NoticeKind = (typeof NOTICE_KINDS)[number];

const KNOWN_KINDS: ReadonlySet<string> = new Set(NOTICE_KINDS);

export const NOTICE_SERVICES = ["slack", "discord", "ntfy", "webhook"] as const;

export type NoticeService = (typeof NOTICE_SERVICES)[number];

const placeSchema = z
  .object({
    addedAt: z.string(),
    addedBy: z.string(),
    host: z.string(),
    id: z.string(),
    kinds: z.array(z.string()),
    last: z
      .object({ at: z.string(), trouble: z.string().nullable() })
      .nullable(),
    name: z.string(),
    service: z.enum(NOTICE_SERVICES).catch("webhook"),
  })
  .transform(({ kinds, ...place }) => ({
    ...place,
    kinds: NOTICE_KINDS.filter((kind) => kinds.includes(kind)),
    newerKinds: kinds.filter((kind) => !KNOWN_KINDS.has(kind)),
  }));

/**
 * Somewhere the hub sends its notices. The hub never gives its address back. A hub newer than this
 * page may name a service the page does not know, which counts as another webhook, and kinds it
 * does not know, which are in `newerKinds` so that a change sends them back.
 */
export type NoticePlace = z.output<typeof placeSchema>;

const listSchema = z.object({
  canSave: z.boolean().default(true),
  places: z.array(z.unknown()).transform((places) =>
    places.flatMap((each) => {
      const place = placeSchema.safeParse(each);

      return place.success ? [place.data] : [];
    })
  ),
});

export const MAX_PLACES = 20;

interface KindWords {
  readonly label: string;
  /** The kind in the middle of a sentence. */
  readonly said: string;
  readonly why: string;
}

export const KIND_WORDS: Readonly<Record<NoticeKind, KindWords>> = {
  backups: {
    label: "Backups",
    said: "backups",
    why: "One failed, or none has worked for 2 days.",
  },
  machines: {
    label: "Machines",
    said: "machines",
    why: "One went offline, or came back.",
  },
  programs: {
    label: "Rex terminals",
    said: "Rex terminals",
    why: "A program waits for you, or failed.",
  },
  projects: {
    label: "Projects",
    said: "projects",
    why: "One went down, or its release failed.",
  },
  services: {
    label: "Services",
    said: "services",
    why: "One keeps restarting.",
  },
  usage: {
    label: "Disk, memory and load",
    said: "disk, memory and load",
    why: "A machine runs short.",
  },
};

/** What a new place hears about until the person says otherwise. */
export const FIRST_KINDS: readonly NoticeKind[] = NOTICE_KINDS.filter(
  (kind) => kind !== "programs"
);

const kindsSaid = (kinds: readonly NoticeKind[]) =>
  listed(
    NOTICE_KINDS.flatMap((kind) =>
      kinds.includes(kind) ? [KIND_WORDS[kind].said] : []
    )
  );

export const hearsText = (kinds: readonly NoticeKind[]) => {
  if (kinds.length === 0) {
    return "Reload this page to see what it hears about.";
  }

  return kinds.length === NOTICE_KINDS.length
    ? "Hears about everything."
    : `Hears about ${kindsSaid(kinds)}.`;
};

const HOSTS = new Map<string, NoticeService>([
  ["discord.com", "discord"],
  ["discordapp.com", "discord"],
  ["hooks.slack.com", "slack"],
  ["ntfy.sh", "ntfy"],
]);

/** Which service answers at `host`, as the hub tells them apart. */
export const serviceAt = (host: string) =>
  HOSTS.get(host.replace(/:\d+$/u, "")) ?? "webhook";

const WRONG_HOST: Readonly<Record<NoticeService, string | null>> = {
  discord: "A Discord webhook starts with https://discord.com/api/webhooks/.",
  ntfy: "An ntfy topic here starts with https://ntfy.sh/. One on your own server goes under Other webhook.",
  slack: "A Slack webhook starts with https://hooks.slack.com/.",
  webhook: null,
};

const MAX_ADDRESS = 2048;

/** What is wrong with an address for `service`, before the hub is asked, or null. */
export const addressProblem = (typed: string, service: NoticeService) => {
  const address = typed.trim();
  const url = URL.parse(address);

  if (address.length > MAX_ADDRESS) {
    return `An address takes up to ${countText(MAX_ADDRESS)} characters. This one has ${countText(address.length)}.`;
  }

  if (url === null || !["http:", "https:"].includes(url.protocol)) {
    return "An address starts with https:// or http://.";
  }

  if (url.username !== "" || url.password !== "") {
    return "Take the login out of the address.";
  }

  return serviceAt(url.host) === service ? null : WRONG_HOST[service];
};

const NAME = /^(?!\s)[^\p{Cc}]{1,60}(?<!\s)$/u;

export const nameProblem = (
  typed: string,
  others: readonly Pick<NoticePlace, "name">[]
) => {
  const name = typed.trim();

  if (!NAME.test(name)) {
    return "A name takes up to 60 characters.";
  }

  if (name.includes("/") || /^https?:/iu.test(name)) {
    return "Everyone who uses this hub sees the name, so it is no address and holds no /.";
  }

  return others.some((each) => each.name.toLowerCase() === name.toLowerCase())
    ? "Another place has this name."
    : null;
};

/** `name`, or `name 2` and so on while another place has it. */
export const freeName = (
  name: string,
  others: readonly Pick<NoticePlace, "name">[]
) => {
  const taken = new Set(others.map((each) => each.name.toLowerCase()));

  const names = [
    name,
    ...Array.from({ length: MAX_PLACES }, (_, index) => `${name} ${index + 2}`),
  ];

  return names.find((each) => !taken.has(each.toLowerCase())) ?? name;
};

export const troubleOf = ({ last }: Pick<NoticePlace, "last">) =>
  last?.trouble ?? null;

/**
 * The kinds of `place` that no other place gets, once it is gone. One that is broken gets nothing.
 * `settings` is what the hub's own webhook gets.
 */
export const leftUnheard = (
  place: NoticePlace,
  places: readonly NoticePlace[],
  settings: readonly NoticeKind[]
) => {
  const heard = new Set([
    ...settings,
    ...places.flatMap((each) =>
      each.id === place.id || troubleOf(each) !== null ? [] : each.kinds
    ),
  ]);

  return place.kinds.filter((kind) => !heard.has(kind));
};

/** What the webhook in the hub's settings gets. */
export const settingsKinds = (notices: { readonly programs: boolean } | null) =>
  notices === null
    ? []
    : NOTICE_KINDS.filter((kind) => kind !== "programs" || notices.programs);

export const removalQuestion = (
  place: NoticePlace,
  unheard: readonly NoticeKind[],
  isSettingsKnown: boolean
) => {
  const asked = `Remove ${place.name}?`;

  if (unheard.length === 0 && place.newerKinds.length > 0) {
    return asked;
  }

  if (unheard.length === 0) {
    return `${asked} Other places still hear all it does.`;
  }

  const left = `notices about ${kindsSaid(unheard)} then reach nobody.`;

  return isSettingsKnown
    ? `${asked} ${left[0]?.toUpperCase()}${left.slice(1)}`
    : `${asked} Unless the hub's own settings name a webhook, ${left}`;
};

/** Whether the hub refused for want of the key it seals addresses with. */
export const wantsStoreKey = (said: string) => said.includes("HUB_STORE_KEY");

export const STORE_KEY_COMMAND =
  "openssl rand -base64 32 | npx wrangler secret put HUB_STORE_KEY";

interface Wanted {
  readonly address?: string;
  readonly kinds: readonly string[];
  readonly name: string;
}

/** What came of saving a place: saved, no arrival at its address, or a hub with no store key. */
export type Saved =
  | { readonly kind: "no-key" }
  | { readonly kind: "not-sent"; readonly why: string }
  | { readonly kind: "saved"; readonly place: NoticePlace };

const send = (method: string, body?: Wanted) =>
  ({
    method,
    body: body === undefined ? null : JSON.stringify(body),
    cache: "no-store",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(WAIT_MS["notice-places"]),
  }) satisfies RequestInit;

const pathOf = ({ id }: Pick<NoticePlace, "id">) =>
  `${PATH}/${encodeURIComponent(id)}`;

const placeIn = (status: number, body: string) => {
  const place = placeSchema.safeParse(jsonIn(body));

  return status === HTTP_OK && place.success ? place.data : null;
};

const savedIn = (
  status: number,
  { error = "" }: { readonly error?: string | undefined },
  body: string
) => {
  if (status === HTTP_NOT_SENT) {
    return {
      kind: "not-sent",
      why: error === "" ? "The test did not arrive." : error,
    } satisfies Saved;
  }

  if (status === HTTP_UNAVAILABLE && wantsStoreKey(error)) {
    return { kind: "no-key" } satisfies Saved;
  }

  const place = placeIn(status, body);

  return place === null ? null : ({ kind: "saved", place } satisfies Saved);
};

export const requestNoticePlaces = async (request: FetchLike = askOnce) =>
  await settle(
    request(PATH, {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS["notice-places"]),
    }),
    (status, _, body) => {
      const list = listSchema.safeParse(jsonIn(body));

      return status === HTTP_OK && list.success ? list.data : null;
    },
    "The hub did not say where it sends notices."
  );

/** Adds a place, or changes `place`, which keeps its address when `wanted` has none. */
export const requestPlace = async (
  place: NoticePlace | null,
  wanted: Wanted,
  request: FetchLike = askOnce
) =>
  await settle<Saved>(
    place === null
      ? request(PATH, send("POST", wanted))
      : request(pathOf(place), send("PUT", wanted)),
    savedIn,
    `The hub did not save ${wanted.name}.`,
    `may have saved ${wanted.name}. This page shows whether it did.`
  );

export const requestTest = async (
  place: NoticePlace,
  request: FetchLike = askOnce
) =>
  await settle(
    request(`${pathOf(place)}/test`, send("POST")),
    (status, _, body) => placeIn(status, body),
    `The hub did not send a test to ${place.name}.`,
    `may have sent a test to ${place.name}.`
  );

export const requestRemoval = async (
  place: NoticePlace,
  request: FetchLike = askOnce
) =>
  await settle(
    request(pathOf(place), send("DELETE")),
    (status) => (status === HTTP_OK ? place.id : null),
    `The hub did not remove ${place.name}.`,
    `may have removed ${place.name}. This page shows whether it did.`
  );

export const placesText = (count: number) =>
  `${countText(count)} ${count === 1 ? "place" : "places"}`;
