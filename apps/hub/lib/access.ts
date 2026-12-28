import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { inviteeIn, isEmail } from "@/lib/invites";
import { jsonIn, settle } from "@/lib/ops";
import { ROLE_LABEL, ROLES } from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { WAIT_MS } from "@/lib/wait";

const ACCESS_PATH = "/api/access";

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;

const DOORS = ["invited", "requests"] as const;

/** Whether a stranger may ask to join. */
export type Door = (typeof DOORS)[number];

const allowedSchema = z.object({
  for: z.string(),
  id: z.string(),
  kind: z.enum(["account", "domain", "email"]),
  people: z.number(),
  role: z.enum(ROLES),
});

/** A row of the allow list. `people` counts who is in by it. */
export type Allowed = z.infer<typeof allowedSchema>;

const waitingSchema = z.object({
  askedAt: z.string(),
  expiresAt: z.string(),
  id: z.string(),
  login: z.string(),
  note: z.string(),
});

/** Somebody who asked to join and waits for an answer. `id` is their GitHub account's. */
export type Waiting = z.infer<typeof waitingSchema>;

const accessSchema = z.object({
  allowed: z.array(allowedSchema),
  door: z.enum(DOORS),
  requests: z.array(waitingSchema),
});

export type Access = z.infer<typeof accessSchema>;

export const waitingName = ({ id, login }: Pick<Waiting, "id" | "login">) =>
  login === "" ? `GitHub id ${id}` : login;

/** What a refusal of the switch is kept under, until the next one that is taken. */
export const DOOR = "door";

/** What a refusal of the allow list's form is kept under. */
export const ALLOW_FORM = "allow";

export const aboutWaiting = ({ id }: Pick<Waiting, "id">) => `request ${id}`;

export const aboutAllowed = ({ id }: Pick<Allowed, "id">) => `allowed ${id}`;

const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const DOMAIN = new RegExp(`^(?:${LABEL}\\.)+${LABEL}$`, "iu");
const EMAIL = new RegExp(`^[!-?A-~]+@(?:${LABEL}\\.)+${LABEL}$`, "iu");
const MAX_NAMED = 254;

type Named = Pick<Allowed, "for" | "kind">;

/**
 * What a typed line names for the allow list: a login or an email, as an invite reads them, or a
 * domain, as `example.com` or `@example.com`. Null for what the hub would not take.
 */
export const allowedIn = (typed: string) => {
  const domain = typed.trim().replace(/^@/u, "").toLowerCase();

  if (DOMAIN.test(domain) && domain.length <= MAX_NAMED) {
    return { for: domain, kind: "domain" } satisfies Named;
  }

  const named = inviteeIn(typed);

  if (named === null) {
    return null;
  }

  if (!isEmail(named)) {
    return { for: named, kind: "account" } satisfies Named;
  }

  return EMAIL.test(named)
    ? ({ for: named, kind: "email" } satisfies Named)
    : null;
};

const sending = (method: string, body?: Record<string, string>) =>
  ({
    method,
    body: body === undefined ? null : JSON.stringify(body),
    cache: "no-store",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(WAIT_MS.people),
  }) satisfies RequestInit;

export const requestAccess = async (request: FetchLike = askOnce) =>
  await settle(
    request(ACCESS_PATH, {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS.people),
    }),
    (status, _, body) => {
      const access = accessSchema.safeParse(jsonIn(body));

      return status === HTTP_OK && access.success ? access.data : null;
    },
    "The hub did not say who may come in."
  );

const LOOK = "This page shows whether it did.";

export const requestDoor = async (door: Door, request: FetchLike = askOnce) =>
  await settle(
    request(ACCESS_PATH, sending("PUT", { door })),
    (status) => (status === HTTP_OK ? door : null),
    "The hub did not change who may ask to join.",
    `may have changed who may ask to join. ${LOOK}`
  );

export const requestAllowing = async (
  { for: named }: Pick<Allowed, "for">,
  role: Role,
  request: FetchLike = askOnce
) =>
  await settle(
    request(`${ACCESS_PATH}/allowed`, sending("POST", { for: named, role })),
    (status, _, body) => {
      const added = allowedSchema.safeParse(jsonIn(body));

      return status === HTTP_CREATED && added.success ? added.data : null;
    },
    `The hub did not add ${named}.`,
    `may have added ${named}. ${LOOK}`
  );

export const requestDisallowing = async (
  { for: named, id }: Pick<Allowed, "for" | "id">,
  request: FetchLike = askOnce
) =>
  await settle(
    request(
      `${ACCESS_PATH}/allowed/${encodeURIComponent(id)}`,
      sending("DELETE")
    ),
    (status) => (status === HTTP_OK ? id : null),
    `The hub did not take ${named} off the list.`,
    `may have taken ${named} off the list. ${LOOK}`
  );

const requestPath = ({ id }: Pick<Waiting, "id">) =>
  `${ACCESS_PATH}/requests/${encodeURIComponent(id)}`;

export const requestAccepting = async (
  waiting: Waiting,
  role: Role,
  request: FetchLike = askOnce
) =>
  await settle(
    request(requestPath(waiting), sending("PUT", { role })),
    (status) => (status === HTTP_OK ? role : null),
    `The hub did not let ${waitingName(waiting)} in.`,
    `may have let ${waitingName(waiting)} in. ${LOOK}`
  );

export const requestRefusing = async (
  waiting: Waiting,
  request: FetchLike = askOnce
) =>
  await settle(
    request(requestPath(waiting), sending("DELETE")),
    (status) => (status === HTTP_OK ? waiting.id : null),
    `The hub did not say no to ${waitingName(waiting)}.`,
    `may have said no to ${waitingName(waiting)}. ${LOOK}`
  );

/** The longest note the hub takes, in characters as JavaScript counts them. */
export const MAX_NOTE = 200;

const NOT_IN_A_LINE =
  /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]+/gu;

/** A typed note as the hub takes it: one line, with nothing in it that turns the text around. */
export const noteIn = (typed: string) =>
  typed.replaceAll(NOT_IN_A_LINE, " ").trim();

/**
 * Asks to join, for the GitHub account that is signed in. `again` is the hub's no, which the next
 * answer to who is signed in explains.
 */
export const requestJoining = async (
  note: string,
  request: FetchLike = askOnce
) =>
  await settle<"again" | "sent">(
    request(`${ACCESS_PATH}/ask`, sending("POST", { note: noteIn(note) })),
    (status) => {
      if (status === HTTP_CREATED) {
        return "sent";
      }

      return status === HTTP_CONFLICT || status === HTTP_FORBIDDEN
        ? "again"
        : null;
    },
    "The hub did not take your request."
  );

export const DOOR_OPTIONS = [
  { key: "invited", label: "Invited people only", value: "invited" },
  {
    key: "requests",
    label: "Invited people and requests",
    value: "requests",
  },
] as const satisfies readonly { key: Door; label: string; value: Door }[];

export const doorNamed = (name: string) => DOORS.find((door) => door === name);

export const DOOR_ABOUT = {
  invited: "A stranger is turned away, and cannot ask to join.",
  requests:
    "A stranger can sign in with GitHub and ask to join. They see nothing else until an owner lets them in.",
} satisfies Record<Door, string>;

const countPeople = (count: number) =>
  count === 1 ? "1 person" : `${count} people`;

const inBy = (count: number) =>
  count === 0 ? "nobody is in by it yet" : `${countPeople(count)} in by it`;

/** What a row of the allow list lets in, and who came in by it. */
export const allowedAbout = ({ kind, people }: Allowed) => {
  switch (kind) {
    case "account": {
      return "GitHub account";
    }

    case "domain": {
      return `Everybody with a verified address there · ${inBy(people)}`;
    }

    case "email": {
      return `Whoever has this verified address · ${inBy(people)}`;
    }

    default: {
      return kind satisfies never;
    }
  }
};

export const domainQuestion = (domain: string, role: Role) =>
  `Let in everybody with a verified address at ${domain}, as ${ROLE_LABEL[role]}? At a public mail service that is anybody at all, so name only a domain your team controls.`;

/** What was added, and when it lets somebody in. */
export const addedText = ({ for: named, kind, role }: Allowed) => {
  const as = `as ${ROLE_LABEL[role]}`;

  return kind === "account"
    ? `${named} is in ${as}.`
    : `${kind === "domain" ? "Everybody at " : ""}${named} comes in ${as} at their next sign-in.`;
};

export const disallowQuestion = (
  { for: named, kind, people }: Allowed,
  isYou: boolean
) => {
  const asked = `Take ${named} off the allow list?`;

  if (isYou) {
    return `${asked} That takes you out of this hub, and only another owner can let you back in.`;
  }

  if (kind === "account") {
    return `${asked} They can use this hub no more.`;
  }

  if (people === 0) {
    return `${asked} Nobody is in by it.`;
  }

  return `${asked} ${countPeople(people)} ${people === 1 ? "is" : "are"} in by it, and can use this hub no more.`;
};

export const refuseQuestion = (waiting: Waiting) =>
  `Say no to ${waitingName(waiting)}? They cannot ask again, and no email or domain on the allow list lets them in. You can still invite them.`;
