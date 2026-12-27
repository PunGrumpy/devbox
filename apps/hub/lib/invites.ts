import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { span } from "@/lib/machines";
import { jsonIn, settle } from "@/lib/ops";
import { loginIn } from "@/lib/people";
import { ROLES } from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { WAIT_MS } from "@/lib/wait";

const INVITES_PATH = "/api/invites";

const HTTP_OK = 200;
const HTTP_CREATED = 201;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

const inviteSchema = z.object({
  expiresAt: z.string(),
  for: z.string(),
  id: z.string(),
  role: z.enum(ROLES),
});

/** An invite nobody has taken yet. `for` is a GitHub login or an email. */
export type Invite = z.infer<typeof inviteSchema>;

const listSchema = z.object({ invites: z.array(inviteSchema) });

const madeSchema = inviteSchema.extend({ link: z.string() });

/** An invite as the hub answers once, with the only copy of its link. */
export type MadeInvite = z.infer<typeof madeSchema>;

const EMAIL = /^[^\s@]+@[^\s@]+$/u;
const MAX_EMAIL = 254;
const BRACKETED = /<(?<email>[^<>]+)>\s*$/u;
const PROFILE = /^(?:https?:\/\/)?(?:www\.)?github\.com\/(?<login>[^/?#]+)/iu;

export const isEmail = (invited: string) => invited.includes("@");

/**
 * Who a typed or pasted line names: a login, as `octocat`, `@octocat` or the address of their
 * profile, or an email, also as a mail app copies it, `Jo <jo@example.com>`. Null for neither.
 */
export const inviteeIn = (typed: string) => {
  const line = typed.trim();

  const email = (BRACKETED.exec(line)?.groups?.email ?? line)
    .replace(/^mailto:/iu, "")
    .trim();

  if (EMAIL.test(email) && email.length <= MAX_EMAIL) {
    return email;
  }

  return loginIn(PROFILE.exec(line)?.groups?.login ?? line);
};

const SECOND_MS = 1000;

export const ranOut = ({ expiresAt }: Pick<Invite, "expiresAt">, now: number) =>
  Date.parse(expiresAt) <= now;

/** How long an invite can still be taken, or that it no longer can. */
export const leftText = (expiresAt: string, now: number) =>
  ranOut({ expiresAt }, now)
    ? "ran out"
    : `${span(Math.max(SECOND_MS, Date.parse(expiresAt) - now))} left`;

/** Whether `invites` has one for `invited` that can still be taken. */
export const isInvited = (
  invited: string,
  invites: readonly Invite[],
  now: number
) =>
  invites.some(
    (each) =>
      each.for.toLowerCase() === invited.toLowerCase() && !ranOut(each, now)
  );

export const requestInvites = async (request: FetchLike = askOnce) =>
  await settle(
    request(INVITES_PATH, {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS.people),
    }),
    (status, _, body) => {
      const list = listSchema.safeParse(jsonIn(body));

      return status === HTTP_OK && list.success ? list.data.invites : null;
    },
    "The hub did not say who is invited."
  );

/** Makes an invite. One for somebody who has an open one takes its place, and the link before stops working. */
export const requestInvite = async (
  invited: string,
  role: Role,
  request: FetchLike = askOnce
) =>
  await settle(
    request(INVITES_PATH, {
      body: JSON.stringify({ for: invited, role }),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(WAIT_MS.people),
    }),
    (status, _, body) => {
      const made = madeSchema.safeParse(jsonIn(body));

      return status === HTTP_CREATED && made.success ? made.data : null;
    },
    `The hub did not invite ${invited}.`,
    `may have invited ${invited}. The list shows whether it did, and New link there makes one you can copy.`
  );

export const requestWithdrawal = async (
  { for: invited, id }: Pick<Invite, "for" | "id">,
  request: FetchLike = askOnce
) =>
  await settle(
    request(`${INVITES_PATH}/${encodeURIComponent(id)}`, {
      cache: "no-store",
      method: "DELETE",
      signal: AbortSignal.timeout(WAIT_MS.people),
    }),
    (status) => (status === HTTP_OK ? id : null),
    `The hub did not withdraw the invite for ${invited}.`,
    `may have withdrawn the invite for ${invited}. The list shows whether it did.`
  );

const lookSchema = z.object({
  by: z.string().nullable(),
  expiresAt: z.string(),
  login: z.string().nullable(),
  role: z.enum(ROLES),
});

/**
 * What a link says before anybody signs in. `login` is the one account that may take it, or null for
 * whoever opens it first, and `by` is who made it, where the hub knows their login.
 */
export type InviteLook = z.infer<typeof lookSchema>;

const withToken = (token: string) =>
  ({
    body: JSON.stringify({ token }),
    cache: "no-store",
    headers: { "content-type": "application/json" },
    method: "POST",
    signal: AbortSignal.timeout(WAIT_MS.people),
  }) satisfies RequestInit;

/** What came of opening a link, where `gone` is one that opens nothing any more. */
export type Looked =
  | { readonly kind: "gone" }
  | { readonly kind: "open"; readonly look: InviteLook }
  | { readonly kind: "unread"; readonly message: string };

/** Asks the hub what the invite behind a link says. It needs no session. */
export const requestLook = async (
  token: string,
  request: FetchLike = askOnce
) => {
  const outcome = await settle<Looked>(
    request(`${INVITES_PATH}/look`, withToken(token)),
    (status, _, body) => {
      if (status === HTTP_NOT_FOUND) {
        return { kind: "gone" };
      }

      const look = lookSchema.safeParse(jsonIn(body));

      return status === HTTP_OK && look.success
        ? { kind: "open", look: look.data }
        : null;
    },
    "The hub did not say what this invite is for."
  );

  return outcome.ok
    ? outcome.value
    : ({ kind: "unread", message: outcome.message } satisfies Looked);
};

const TAKEN = new Map([
  [HTTP_OK, "in"],
  [HTTP_CONFLICT, "in"],
  [HTTP_UNAUTHORIZED, "signed-out"],
  [HTTP_FORBIDDEN, "other-account"],
  [HTTP_NOT_FOUND, "gone"],
] as const);

/**
 * Takes the invite for the GitHub account that is signed in. `in` is also the answer for somebody
 * who has a role already, whose invite stays open.
 */
export const requestTake = async (
  token: string,
  request: FetchLike = askOnce
) => {
  const outcome = await settle(
    request(`${INVITES_PATH}/take`, withToken(token)),
    (status) => {
      const kind = [...TAKEN].find(([each]) => each === status)?.[1];

      return kind ?? null;
    },
    "The hub did not take the invite."
  );

  return outcome.ok
    ? { kind: outcome.value }
    : ({ kind: "failed", message: outcome.message } as const);
};
