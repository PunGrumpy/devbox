import { z } from "zod";

import { allowedIn } from "@/lib/access";
import type { Access, Allowed, Door, Waiting } from "@/lib/access";
import type { Guest } from "@/lib/auth";
import { ROLES } from "@/lib/roles";

import { datasetOf, LONG_EMAIL } from "./datasets";
import type { Dataset } from "./datasets";
import { letIn, loginsIn, takeOut } from "./people";
import { refuse } from "./refuse";

const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

const HOUR_MS = 3_600_000;
const OPEN_MS = 14 * 24 * HOUR_MS;
const LOOK_UP_MS = 500;

const UNREADABLE = "The hub cannot read that.";

const row = (
  id: string,
  kind: Allowed["kind"],
  named: string,
  role: Allowed["role"],
  people: number
) => ({ id, kind, people, role, for: named }) satisfies Allowed;

const waiting = (id: string, login: string, note: string, hours: number) => {
  const asked = Date.now() - hours * HOUR_MS;

  return {
    askedAt: new Date(asked).toISOString(),
    expiresAt: new Date(asked + OPEN_MS).toISOString(),
    id,
    login,
    note,
  } satisfies Waiting;
};

const NOTE_MAX = 200;

const LONG_NOTE =
  `https://tickets.northwind-industries-holdings.example.com/browse/ONBOARDING-1284?focusedCommentId=${"3f1c9a527d1e4c0b".repeat(8)}`.slice(
    0,
    NOTE_MAX
  );

const CLOSED: Access = { allowed: [], door: "invited", requests: [] };

const kept = new Map<Dataset, Access>([
  [
    "demo",
    {
      allowed: [
        row("1", "account", "example-dev", "member", 1),
        row("2", "email", "friend@example.com", "member", 0),
        row("3", "domain", "example.com", "viewer", 3),
      ],
      door: "requests",
      requests: [
        waiting("8181", "octo-friend", "Jo from the web team", 26),
        waiting("8282", "sample-guest", "", 2),
      ],
    },
  ],
  [
    "many",
    {
      allowed: Array.from({ length: 100 }, (_, index) =>
        row(String(index + 1), "domain", `team-${index}.example`, "viewer", 9)
      ),
      door: "requests",
      requests: Array.from({ length: 50 }, (_, index) =>
        waiting(
          String(7000 + index),
          `stranger-${index}`,
          "Please let me in",
          300 - index
        )
      ),
    },
  ],
  [
    "worst",
    {
      allowed: [
        row(
          "1",
          "account",
          "konstantin-papadopoulos-northwind-indus",
          "owner",
          1
        ),
        row("2", "email", LONG_EMAIL, "member", 1),
        row(
          "3",
          "domain",
          "customer-onboarding-and-billing-support-europe.northwind-industries-holdings.example.com",
          "viewer",
          1240
        ),
        row("4", "domain", "a.example", "viewer", 0),
      ],
      door: "requests",
      requests: [
        waiting(
          "18446744073709551615",
          "wilhelmina-featherstonehaugh-fitzgerald",
          LONG_NOTE,
          330
        ),
        waiting(
          "8",
          "j",
          '<img src=x onerror=alert(1)> **Owner** said yes & "Accept" me',
          3
        ),
        waiting("9", "admin", "ขอเข้าร่วมด้วยครับ مرحبا بالعالم שלום 👩‍👩‍👧‍👦", 1),
        waiting("10", "", "", 0),
      ],
    },
  ],
]);

const accessOf = (request: Request) => kept.get(datasetOf(request)) ?? CLOSED;

const keep = (request: Request, over: Partial<Access>) => {
  kept.set(datasetOf(request), { ...accessOf(request), ...over });
};

const STANDINGS = ["closed", "open", "refused", "sent"] as const;

const COOKIE = /(?:^|;\s*)devbox-request=(?<request>[a-z]+)/u;

const answers = new Map<Dataset, "refused" | "sent">();

/**
 * How a guest stands with asking to join, as the `devbox-request` cookie says, or else what the
 * switch and what they asked before make of it.
 */
export const standingIn = (request: Request) => {
  const said = COOKIE.exec(request.headers.get("cookie") ?? "")?.groups
    ?.request;

  const standing =
    answers.get(datasetOf(request)) ??
    STANDINGS.find((each) => each === said) ??
    (accessOf(request).door === "requests" ? "open" : "closed");

  return standing satisfies Guest["request"];
};

const askSchema = z.object({ note: z.string().max(200) });

/** Asks to join as `id`, for a guest who may. */
export const askRoute = async (
  request: Request,
  { id, login }: Pick<Guest, "id" | "login">
) => {
  const standing = standingIn(request);
  const asked = askSchema.safeParse(await request.json());

  if (!asked.success) {
    return refuse(HTTP_BAD_REQUEST, UNREADABLE);
  }

  await Bun.sleep(LOOK_UP_MS);

  if (standing !== "open") {
    return refuse(
      standing === "sent" ? HTTP_CONFLICT : HTTP_FORBIDDEN,
      "This hub takes no request from you now."
    );
  }

  answers.set(datasetOf(request), "sent");
  keep(request, {
    requests: [
      ...accessOf(request).requests,
      waiting(id, login, asked.data.note, 0),
    ],
  });

  return Response.json({ request: "sent" }, { status: HTTP_CREATED });
};

const roleSchema = z.object({ role: z.enum(ROLES) });

const takeRequest = (request: Request, id: string) => {
  const { requests } = accessOf(request);
  const found = requests.find((each) => each.id === id);

  keep(request, { requests: requests.filter((each) => each !== found) });

  return found;
};

const answer = async (request: Request, id: string) => {
  const isYes = request.method === "PUT";
  const asked = roleSchema.safeParse(isYes ? await request.json() : {});

  if (isYes && !asked.success) {
    return refuse(HTTP_BAD_REQUEST, UNREADABLE);
  }

  await Bun.sleep(LOOK_UP_MS);

  const found = takeRequest(request, id);

  if (found === undefined) {
    return refuse(
      HTTP_NOT_FOUND,
      "Nobody with that id waits for an answer. Another owner may have given it, or the request ended."
    );
  }

  const { login } = found;

  if (asked.success) {
    return Response.json(letIn(request, { id, login, role: asked.data.role }));
  }

  answers.set(datasetOf(request), "refused");

  return Response.json({ id, login });
};

const allowSchema = z.object({
  for: z.string(),
  role: z.enum(ROLES).default("viewer"),
});

const allow = async (request: Request) => {
  const asked = allowSchema.safeParse(await request.json());

  if (!asked.success) {
    return refuse(HTTP_BAD_REQUEST, UNREADABLE);
  }

  const { for: text, role } = asked.data;
  const named = allowedIn(text);

  if (named === null || (named.kind !== "account" && role === "owner")) {
    return refuse(HTTP_BAD_REQUEST, UNREADABLE);
  }

  await Bun.sleep(LOOK_UP_MS);

  if (named.for === "nobody") {
    return refuse(HTTP_NOT_FOUND, "GitHub has no account named nobody.");
  }

  if (named.kind === "account" && loginsIn(request).includes(named.for)) {
    return refuse(
      HTTP_CONFLICT,
      `${named.for} may use this hub already. Change their role instead.`
    );
  }

  const id = String(Date.now());
  const isAccount = named.kind === "account";
  const added = row(id, named.kind, named.for, role, isAccount ? 1 : 0);

  if (isAccount) {
    letIn(request, { id, role, login: named.for });
  }

  keep(request, { allowed: [...accessOf(request).allowed, added] });

  return Response.json(added, { status: HTTP_CREATED });
};

const disallow = (request: Request, id: string) => {
  const { allowed } = accessOf(request);
  const found = allowed.find((each) => each.id === id);

  if (found === undefined) {
    return refuse(HTTP_NOT_FOUND, "No row of the allow list has that id.");
  }

  if (found.kind === "account") {
    takeOut(request, found.for);
  }

  keep(request, { allowed: allowed.filter((each) => each !== found) });

  return Response.json(found);
};

const doorSchema = z.object({
  door: z.enum(["invited", "requests"] satisfies readonly Door[]),
});

/** What an owner asks of who may come in: the switch, the allow list and the requests. */
export const accessRoute = async (
  request: Request,
  what: string | undefined,
  id: string | undefined
) => {
  if (what === "requests" && id !== undefined) {
    return await answer(request, id);
  }

  if (what === "allowed") {
    return id === undefined ? await allow(request) : disallow(request, id);
  }

  if (request.method === "PUT") {
    const asked = doorSchema.safeParse(await request.json());

    if (!asked.success) {
      return refuse(HTTP_BAD_REQUEST, UNREADABLE);
    }

    const { door } = asked.data;

    await Bun.sleep(LOOK_UP_MS);
    keep(request, { door });

    return Response.json({ door });
  }

  return Response.json(accessOf(request));
};
