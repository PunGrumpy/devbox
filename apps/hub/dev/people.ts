import { z } from "zod";

import type { Person } from "@/lib/people";
import { leastFor, may, ROLES } from "@/lib/roles";
import type { Ask, Role } from "@/lib/roles";

import { datasetOf } from "./datasets";
import type { Dataset } from "./datasets";
import { refuse } from "./refuse";

const HTTP_CREATED = 201;
const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

const LOOK_UP_MS = 900;

const COOKIE = /(?:^|;\s*)devbox-role=(?<role>[a-z]+)/u;

const YOU = {
  alone: ["4242", "made-up-user"],
  apart: ["4242", "made-up-user"],
  busy: ["4242", "made-up-user"],
  copies: ["4242", "made-up-user"],
  crowd: ["4242", "made-up-user"],
  demo: ["4242", "made-up-user"],
  dozen: ["4242", "made-up-user"],
  folders: ["4242", "made-up-user"],
  empty: ["4242", "made-up-user"],
  few: ["4242", "made-up-user"],
  many: ["4242", "made-up-user"],
  odd: ["4242", "made-up-user"],
  one: ["7", "jo"],
  quiet: ["4242", "made-up-user"],
  together: ["4242", "made-up-user"],
  worst: ["4242", "aleksandra-wisniewska-kowalczyk-dev-ops"],
  yours: ["4242", "made-up-user"],
} as const satisfies Record<Dataset, readonly [id: string, login: string]>;

const added = (id: string, login: string, role: Role) =>
  ({ id, login, role }) satisfies Person;

const unnamed = (id: string) =>
  ({ id, login: null, role: "owner" }) satisfies Person;

const others = new Map<Dataset, readonly Person[]>([
  [
    "demo",
    [
      unnamed("6262"),
      added("5151", "example-dev", "member"),
      added("7373", "sample-reader", "viewer"),
    ],
  ],
  [
    "many",
    Array.from({ length: 60 }, (_, index) =>
      added(
        String(9000 + index),
        `person-${index}`,
        ROLES[index % 3] ?? "viewer"
      )
    ),
  ],
  [
    "worst",
    [
      unnamed("18446744073709551615"),
      added(
        "99887766554433",
        "konstantin-papadopoulos-northwind-indus",
        "member"
      ),
      added("8", "j", "viewer"),
      added(
        "1002003004005006",
        "customer-onboarding-eu-west-1-release-bot",
        "owner"
      ),
    ],
  ],
]);

const yours = new Map<string, Role | null>();

/**
 * What the person may do, as the `devbox-role` cookie says until the page changes it. Without it they
 * are an owner. Null is a guest, as `guest` in the cookie says, who may only take an invite.
 */
export const roleIn = (request: Request) => {
  const asked = COOKIE.exec(request.headers.get("cookie") ?? "")?.groups?.role;
  const role = ROLES.find((each) => each === asked);
  const changed = yours.get(`${datasetOf(request)}/${asked}`);

  if (changed !== undefined) {
    return changed;
  }

  return asked === "guest" ? null : (role ?? "owner");
};

/** Gives whoever is signed in a role, as an invite they took does. */
export const join = (request: Request, role: Role) => {
  const asked = COOKIE.exec(request.headers.get("cookie") ?? "")?.groups?.role;

  yours.set(`${datasetOf(request)}/${asked}`, role);
};

const youIn = (request: Request) => {
  const [id, login] = YOU[datasetOf(request)];
  const role = roleIn(request);

  return role === null ? [] : [added(id, login, role)];
};

/** The logins that may use the hub already. */
export const loginsIn = (request: Request) =>
  [...youIn(request), ...(others.get(datasetOf(request)) ?? [])].map(
    ({ login }) => login
  );

const change = (request: Request, person: Person, role: Role | null) => {
  const dataset = datasetOf(request);

  if (person.id === YOU[dataset][0]) {
    const asked = COOKIE.exec(request.headers.get("cookie") ?? "")?.groups
      ?.role;

    yours.set(`${dataset}/${asked}`, role);

    return;
  }

  others.set(
    dataset,
    (others.get(dataset) ?? []).flatMap((each) => {
      if (each.id !== person.id) {
        return [each];
      }

      return role === null ? [] : [{ ...each, role }];
    })
  );
};

/** Has `person` use the hub, as an answer to their request or a row of the allow list does. */
export const letIn = (request: Request, person: Person) => {
  const dataset = datasetOf(request);

  if (person.id === YOU[dataset][0]) {
    change(request, person, person.role);
  } else {
    others.set(dataset, [...(others.get(dataset) ?? []), person]);
  }

  return person;
};

/** Takes out whoever has `login`, as taking their row off the allow list does. */
export const takeOut = (request: Request, login: string) => {
  const dataset = datasetOf(request);

  others.set(
    dataset,
    (others.get(dataset) ?? []).filter((each) => each.login !== login)
  );
};

const addingSchema = z.object({ login: z.string(), role: z.enum(ROLES) });
const changingSchema = z.object({ role: z.enum(ROLES) });

const add = async (request: Request, people: readonly Person[]) => {
  const body = addingSchema.safeParse(await request.json());

  if (!body.success) {
    return refuse(HTTP_BAD_REQUEST, "Send a login and a role.");
  }

  const { login, role } = body.data;

  await Bun.sleep(LOOK_UP_MS);

  if (login === "nobody") {
    return refuse(HTTP_NOT_FOUND, `GitHub has no account named ${login}.`);
  }

  if (login.endsWith("-org")) {
    return refuse(
      HTTP_BAD_REQUEST,
      `${login} on GitHub is not a person's account.`
    );
  }

  if (people.some((each) => each.login === login)) {
    return refuse(
      HTTP_CONFLICT,
      `${login} may use this hub already. Change their role instead.`
    );
  }

  const person = added(String(Date.now()), login, role);
  const dataset = datasetOf(request);
  others.set(dataset, [...(others.get(dataset) ?? []), person]);

  return Response.json(person, { status: HTTP_CREATED });
};

const PEOPLE_ASKS = new Map<string, Ask>([
  ["DELETE", "remove-person"],
  ["POST", "add-person"],
  ["PUT", "change-role"],
]);

export const peopleRoute = async (request: Request, id: string | undefined) => {
  const people = [...youIn(request), ...(others.get(datasetOf(request)) ?? [])];

  if (id === undefined) {
    return request.method === "POST"
      ? await add(request, people)
      : Response.json({ people });
  }

  const sent =
    request.method === "DELETE"
      ? { role: null }
      : changingSchema.safeParse(await request.json()).data;

  if (sent === undefined) {
    return refuse(
      HTTP_BAD_REQUEST,
      'Send {"role": "viewer"}, or "member" or "owner".'
    );
  }

  const person = people.find((each) => each.id === id);

  if (person === undefined) {
    return refuse(HTTP_NOT_FOUND, "Nobody on this hub has that id.");
  }

  const { role } = sent;

  if (
    role !== "owner" &&
    !people.some((each) => each.role === "owner" && each.id !== person.id)
  ) {
    return refuse(
      HTTP_CONFLICT,
      "This is the only owner of this hub. Make somebody else an owner first."
    );
  }

  change(request, person, role);

  if (role === null) {
    return Response.json(person);
  }

  return Response.json({ ...person, role });
};

const NOTICE_PLACE_ASKS = new Map<string, Ask>([
  ["DELETE", "remove-notice-place"],
  ["POST", "add-notice-place"],
  ["PUT", "change-notice-place"],
]);

const AGENT_TOKEN_ASKS = new Map<string, Ask>([
  ["DELETE", "remove-agent-token"],
  ["POST", "add-agent-token"],
  ["PUT", "change-agent-token"],
]);

const agentTokenAsk = (method: string, what: string) =>
  method === "POST" && what === "replace"
    ? "replace-agent-token"
    : AGENT_TOKEN_ASKS.get(method);

const noticePlaceAsk = (method: string, what: string) =>
  method === "POST" && what === "test"
    ? "test-notice-place"
    : NOTICE_PLACE_ASKS.get(method);

const DOTFILES_ASKS = new Map<string, Ask>([
  ["DELETE", "remove-dotfiles"],
  ["PUT", "save-dotfiles"],
]);

const SETUPS_ASKS = new Map<string, Ask>([
  ["DELETE", "remove-setup"],
  ["POST", "add-setup"],
  ["PUT", "change-setup"],
]);

const dotfilesAsk = (method: string, id: string, version: string) => {
  if (method === "GET") {
    return version === "" ? undefined : "read-dotfiles";
  }

  if (method === "POST") {
    return id === "" ? "add-dotfiles" : "code-for-dotfiles";
  }

  return DOTFILES_ASKS.get(method);
};

const setupsAsk = (method: string, part: string) => {
  if (method === "GET") {
    return part === "changes" ? "setup-changes" : "setups";
  }

  if (part === "give") {
    return "give";
  }

  return part === "waits" ? "cancel-wait" : SETUPS_ASKS.get(method);
};

const HUB_ASKS = new Map<string, Ask>([
  ["DELETE cloudflare", "disconnect-cloudflare"],
  ["POST enroll", "enroll"],
  ["PUT cloudflare", "connect-cloudflare"],
]);

const ACCESS_ASKS = new Map<string, Ask>([
  ["DELETE allowed", "remove-allowed"],
  ["DELETE requests", "refuse-request"],
  ["GET ", "change-door"],
  ["POST allowed", "add-allowed"],
  ["PUT ", "change-door"],
  ["PUT requests", "accept-request"],
]);

const MACHINE_ASKS = new Map<string, Ask>([
  ["DELETE ", "forget"],
  ["DELETE database", "remove-database"],
  ["DELETE project", "remove-project"],
  ["DELETE tunnel", "untunnel"],
  ["GET board", "board"],
  ["GET connections", "connections"],
  ["GET journal", "journal"],
  ["GET log", "log"],
  ["GET project-log", "project-log"],
  ["POST apply", "apply"],
  ["POST backup-database", "backup-database"],
  ["POST backup-memory", "backup-memory"],
  ["POST backup-project", "backup-project"],
  ["POST copy", "copy"],
  ["POST deploy", "deploy"],
  ["POST leave", "leave"],
  ["POST pair", "pair"],
  ["POST reboot", "reboot"],
  ["POST restart-unit", "restart-unit"],
  ["POST sign-in", "sign-in"],
  ["POST tunnel", "tunnel"],
  ["POST update", "update"],
  ["POST updates", "updates"],
  ["POST database", "database"],
  ["POST project", "project"],
  ["POST project-secret", "project-secret"],
]);

const askIn = (
  { method }: Request,
  [head = "", name = "", what = ""]: readonly string[]
) => {
  if (head === "access") {
    return ACCESS_ASKS.get(`${method} ${name}`);
  }

  if (head === "people") {
    return PEOPLE_ASKS.get(method);
  }

  if (head === "invites") {
    return method === "DELETE" ? "remove-invite" : "add-invite";
  }

  if (head === "agent-tokens") {
    return agentTokenAsk(method, what);
  }

  if (head === "notice-places") {
    return noticePlaceAsk(method, what);
  }

  if (head === "dotfiles") {
    return dotfilesAsk(method, name, what);
  }

  if (head === "setups") {
    return setupsAsk(method, what);
  }

  return head === "machines"
    ? MACHINE_ASKS.get(`${method} ${what}`)
    : HUB_ASKS.get(`${method} ${head}`);
};

const actSchema = z.object({ act: z.enum(["dump", "run"]) });

const WITH_ACTS: ReadonlySet<Ask> = new Set([
  "backup-database",
  "backup-memory",
]);

/** The hub's 403 where the person's role does not reach what `request` asks for, or null. */
export const notAllowed = async (
  request: Request,
  parts: readonly string[]
) => {
  const ask = askIn(request, parts);
  const role = roleIn(request);

  if (ask === undefined || role === null) {
    return null;
  }

  const unit = new URL(request.url).searchParams.get("unit") ?? "";

  const body: unknown = WITH_ACTS.has(ask)
    ? await request.clone().json()
    : null;

  const fields = { unit, ...actSchema.safeParse(body).data };

  return may(role, ask, fields)
    ? null
    : refuse(
        HTTP_FORBIDDEN,
        `This takes the role of ${leastFor(ask, fields)}, and yours is ${role}. An owner of this hub can change it.`
      );
};
