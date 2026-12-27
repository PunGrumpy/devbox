import { z } from "zod";

import { isEmail } from "@/lib/invites";
import type { Invite } from "@/lib/invites";
import { ROLES } from "@/lib/roles";

import { datasetOf } from "./datasets";
import type { Dataset } from "./datasets";
import { join, loginsIn, roleIn } from "./people";

const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

const HOUR_MS = 3_600_000;
const OPEN_MS = 72 * HOUR_MS;
const LOOK_UP_MS = 500;
const MOST = 50;

const open = (
  id: string,
  invited: string,
  role: Invite["role"],
  hours: number
) =>
  ({
    expiresAt: new Date(Date.now() + hours * HOUR_MS).toISOString(),
    for: invited,
    id,
    role,
  }) satisfies Invite;

/** Opens an invite the fake starts with: `i` and its id, and then dashes. */
export const tokenOf = (id: string) => `i${id}`.padEnd(43, "-");

const kept = new Map<Dataset, readonly Invite[]>([
  [
    "demo",
    [
      open("1", "friend@example.com", "member", 68),
      open("2", "sample-dev", "viewer", 5),
    ],
  ],
  [
    "many",
    Array.from({ length: 50 }, (_, index) =>
      open(
        String(index + 1),
        `person-${index}@example.com`,
        "viewer",
        index + 1
      )
    ),
  ],
  [
    "worst",
    [
      open(
        "1",
        "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
        "member",
        71
      ),
      open("2", "j", "owner", 0.4),
    ],
  ],
]);

const links = new Map<string, string>();

const randomToken = () =>
  crypto.randomUUID().replaceAll("-", "").padEnd(43, "x");

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status });

const makingSchema = z.object({ for: z.string(), role: z.enum(ROLES) });

export const invitesRoute = async (
  request: Request,
  id: string | undefined
) => {
  const dataset = datasetOf(request);
  const invites = kept.get(dataset) ?? [];

  if (id !== undefined) {
    const invite = invites.find((each) => each.id === id);

    kept.set(
      dataset,
      invites.filter((each) => each !== invite)
    );

    return invite === undefined
      ? refuse(HTTP_NOT_FOUND, "No open invite on this hub has that id.")
      : Response.json(invite);
  }

  if (request.method !== "POST") {
    return Response.json({ invites });
  }

  const body = makingSchema.safeParse(await request.json());

  if (!body.success) {
    return refuse(HTTP_BAD_REQUEST, "Send a login or an email and a role.");
  }

  const { for: invited, role } = body.data;

  await Bun.sleep(LOOK_UP_MS);

  if (invited === "nobody") {
    return refuse(HTTP_NOT_FOUND, `GitHub has no account named ${invited}.`);
  }

  if (loginsIn(request).includes(invited)) {
    return refuse(
      HTTP_CONFLICT,
      `${invited} may use this hub already. Change their role instead.`
    );
  }

  const was = invites.find((each) => each.for === invited);

  if (was === undefined && invites.length >= MOST) {
    return refuse(
      HTTP_CONFLICT,
      `This hub has ${MOST} open invites, the most it keeps. Withdraw one first.`
    );
  }

  const made = open(
    was?.id ?? String(Date.now()),
    invited,
    role,
    OPEN_MS / HOUR_MS
  );

  kept.set(
    dataset,
    was === undefined
      ? [...invites, made]
      : invites.map((each) => (each === was ? made : each))
  );

  const token = randomToken();
  links.set(made.id, token);
  const origin = request.headers.get("origin") ?? new URL(request.url).origin;

  return Response.json(
    { ...made, link: `${origin}/#/invite/${token}` },
    { status: HTTP_CREATED }
  );
};

const tokenSchema = z.object({ token: z.string() });

/** What a link asks: `look` says what the invite is, and `take` uses it as `login`, null for signed out. */
export const linkRoute = async (
  request: Request,
  what: string,
  login: string | null
) => {
  const dataset = datasetOf(request);
  const { token } = tokenSchema.parse(await request.json());
  const invites = kept.get(dataset) ?? [];

  const invite = invites.find(
    ({ id }) => (links.get(id) ?? tokenOf(id)) === token
  );

  await Bun.sleep(LOOK_UP_MS);

  if (what === "take") {
    const held = roleIn(request);

    if (login === null) {
      return refuse(HTTP_UNAUTHORIZED, "Sign in with GitHub first.");
    }

    if (held !== null) {
      return refuse(
        HTTP_CONFLICT,
        `You may use this hub already, with the role of ${held}. This invite did not change it.`
      );
    }
  }

  if (invite === undefined) {
    return refuse(
      HTTP_NOT_FOUND,
      "This invite cannot be used. It may have been used, withdrawn or replaced, or be more than 3 days old. Ask for a new one."
    );
  }

  if (what === "look") {
    const { expiresAt, for: invited, role } = invite;

    return Response.json({
      expiresAt,
      role,
      by: dataset === "worst" ? null : "made-up-owner",
      login: isEmail(invited) ? null : invited,
    });
  }

  if (!isEmail(invite.for) && invite.for !== login) {
    return refuse(
      HTTP_FORBIDDEN,
      "This invite is for another GitHub account. Sign in as the one it was made for."
    );
  }

  kept.set(
    dataset,
    invites.filter((each) => each !== invite)
  );
  join(request, invite.role);

  return Response.json({ role: invite.role });
};
