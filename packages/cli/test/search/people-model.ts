import { isDeepStrictEqual } from "node:util";

import type { Role } from "../../src/hub/roles.ts";
import { OWNER_ID } from "../support/github.ts";

const REQUEST_MS = 14 * 24 * 60 * 60_000;

export interface Address {
  readonly email: string;
  readonly verified: boolean;
}

/** What an owner types into the allow list, by the account, email or domain it means. */
export const MEANS = {
  "user-7": "7",
  "User-8": "8",
  "kate.private@home.example": "kate.private@home.example",
  "Boss@Work.example": "boss@work.example",
  "home.example": "home.example",
  "@Home.example": "home.example",
  "work.example": "work.example",
} as const;

export type Named = keyof typeof MEANS;

export const ROLES = ["viewer", "member", "owner"] as const;

export type Door = "invited" | "requests";

type AboutSomebody =
  | { readonly do: "add"; readonly who: number; readonly role: Role }
  | { readonly do: "change"; readonly who: number; readonly role: Role }
  | { readonly do: "remove"; readonly who: number }
  | { readonly do: "accept"; readonly who: number; readonly role: Role }
  | { readonly do: "refuse"; readonly who: number };

type OwnerChange =
  | AboutSomebody
  | { readonly do: "allow"; readonly named: Named; readonly role: Role }
  | { readonly do: "drop a row"; readonly row: number }
  | { readonly do: "open"; readonly door: Door };

/** What one request asks the hub to change. `row` counts from the first of the allow list. */
export type Change =
  | OwnerChange
  | { readonly do: "ask to join"; readonly note: string };

/** A change that the account `by` asks of one of the two forms of the hub. */
export interface Asking {
  readonly by: number;
  readonly hub: number;
  readonly change: Change;
}

interface Held {
  readonly role: Role;
  /** The email or domain they came in by, while that decides whether they stay. */
  readonly by: string | null;
}

/**
 * What the hub should hold, as a plain value, so what a step makes of it can be held against what
 * another would. `rows` gives the role of an email or a domain, or null for an account, in the
 * order they were added. `requests` says when each ends.
 */
export interface Model {
  readonly door: Door;
  readonly people: Readonly<Record<string, Held>>;
  readonly rows: readonly (readonly [string, Role | null])[];
  readonly requests: Readonly<Record<string, number>>;
  readonly away: readonly string[];
}

interface Outcome {
  readonly model: Model;
  readonly status: number;
}

export const BEGINS: Model = {
  door: "invited",
  people: { [OWNER_ID]: { role: "owner", by: null } },
  rows: [],
  requests: {},
  away: [],
};

const without = <A>(from: Readonly<Record<string, A>>, id: string) =>
  Object.fromEntries(Object.entries(from).filter(([key]) => key !== id));

export const isIn = ({ people }: Model, id: string) =>
  Object.hasOwn(people, id);

export const letIn = (
  model: Model,
  id: string,
  role: Role,
  by: string | null = null
) =>
  ({
    ...model,
    people: { ...model.people, [id]: { by, role } },
    requests: without(model.requests, id),
    away: model.away.filter((each) => each !== id),
  }) satisfies Model;

const takenOut = (model: Model, id: string) =>
  ({
    ...model,
    people: without(model.people, id),
    rows: model.rows.filter(([key]) => key !== id),
  }) satisfies Model;

const toldNo = (model: Model, id: string) =>
  ({
    ...model,
    requests: without(model.requests, id),
    away: [...model.away, id],
  }) satisfies Model;

const isOnlyOwner = ({ people }: Model, id: string) =>
  people[id]?.role === "owner" &&
  Object.values(people).filter(({ role }) => role === "owner").length === 1;

const waits = ({ requests }: Model, id: string, now: number) =>
  (requests[id] ?? 0) > now;

/** How somebody with no role stands with asking to join. */
export const standing = (model: Model, id: string, now: number) => {
  if (model.away.includes(id)) {
    return "refused";
  }

  if (waits(model, id, now)) {
    return "sent";
  }

  return model.door === "requests" ? "open" : "closed";
};

const isAddress = (key: string) => key.includes(".");

const allowed = (model: Model, key: string, role: Role) => {
  if (isIn(model, key) || model.rows.some(([held]) => held === key)) {
    return { model, status: 409 } satisfies Outcome;
  }

  const added: Model = isAddress(key)
    ? { ...model, rows: [...model.rows, [key, role]] }
    : { ...letIn(model, key, role), rows: [...model.rows, [key, null]] };

  return { model: added, status: 201 } satisfies Outcome;
};

const rowDropped = (model: Model, key: string | undefined) => {
  if (key === undefined || !model.rows.some(([held]) => held === key)) {
    return { model, status: 404 } satisfies Outcome;
  }

  if (isOnlyOwner(model, key)) {
    return { model, status: 409 } satisfies Outcome;
  }

  const stays = Object.entries(model.people).filter(
    ([id, { by }]) => by !== key && id !== key
  );

  return {
    status: 200,
    model: {
      ...model,
      rows: model.rows.filter(([held]) => held !== key),
      people: Object.fromEntries(stays),
    },
  } satisfies Outcome;
};

const joined = (model: Model, by: string, note: string, now: number) => {
  if (note.includes("\n")) {
    return { model, status: 400 } satisfies Outcome;
  }

  if (isIn(model, by)) {
    return { model, status: 409 } satisfies Outcome;
  }

  const stands = standing(model, by, now);

  if (stands !== "open") {
    return { model, status: stands === "sent" ? 409 : 403 } satisfies Outcome;
  }

  return {
    status: 201,
    model: {
      ...model,
      requests: { ...model.requests, [by]: now + REQUEST_MS },
    },
  } satisfies Outcome;
};

type AboutAPerson = Extract<AboutSomebody, { do: "change" | "remove" }>;

const aboutAPerson = (model: Model, change: AboutAPerson) => {
  const who = String(change.who);
  const held = model.people[who];

  if (held === undefined) {
    return { model, status: 404 } satisfies Outcome;
  }

  const role = change.do === "remove" ? null : change.role;

  if (role !== "owner" && isOnlyOwner(model, who)) {
    return { model, status: 409 } satisfies Outcome;
  }

  if (role === null) {
    return {
      status: 200,
      model: toldNo(takenOut(model, who), who),
    } satisfies Outcome;
  }

  const by = role === "owner" ? null : held.by;

  return {
    status: 200,
    model: { ...model, people: { ...model.people, [who]: { by, role } } },
  } satisfies Outcome;
};

type AboutAStranger = Exclude<AboutSomebody, AboutAPerson>;

const aboutAStranger = (model: Model, change: AboutAStranger, now: number) => {
  const who = String(change.who);
  const isPerson = isIn(model, who);

  if (change.do === "add") {
    return isPerson
      ? ({ model, status: 409 } satisfies Outcome)
      : ({
          model: letIn(model, who, change.role),
          status: 201,
        } satisfies Outcome);
  }

  if (isPerson || !waits(model, who, now)) {
    return { model, status: 404 } satisfies Outcome;
  }

  return {
    status: 200,
    model:
      change.do === "accept"
        ? letIn(model, who, change.role)
        : toldNo(model, who),
  } satisfies Outcome;
};

const byOwner = (
  model: Model,
  change: OwnerChange,
  now: number,
  rows: Model["rows"]
) => {
  switch (change.do) {
    case "allow": {
      return allowed(model, MEANS[change.named], change.role);
    }

    case "drop a row": {
      return rowDropped(model, rows[change.row]?.[0]);
    }

    case "open": {
      return {
        model: { ...model, door: change.door },
        status: 200,
      } satisfies Outcome;
    }

    case "change":
    case "remove": {
      return aboutAPerson(model, change);
    }

    case "add":
    case "accept":
    case "refuse": {
      return aboutAStranger(model, change, now);
    }

    default: {
      return change satisfies never;
    }
  }
};

const isBad = (change: Change) =>
  change.do === "allow" &&
  change.role === "owner" &&
  isAddress(MEANS[change.named]);

/** What `asking` makes of the hub at `now`. `rows` is the allow list it picked a row from. */
export const after = (
  model: Model,
  { by, change }: Asking,
  isSignedIn: boolean,
  now: number,
  rows = model.rows
) => {
  const asker = String(by);

  if (!isSignedIn) {
    return { model, status: 401 } satisfies Outcome;
  }

  if (change.do === "ask to join") {
    return joined(model, asker, change.note, now);
  }

  if (!isIn(model, asker)) {
    return { model, status: 401 } satisfies Outcome;
  }

  if (isBad(change)) {
    return { model, status: 400 } satisfies Outcome;
  }

  return model.people[asker]?.role === "owner"
    ? byOwner(model, change, now, rows)
    : ({ model, status: 403 } satisfies Outcome);
};

const KELVIN = "\u212A";

const inLowerCase = (text: string) =>
  text.replaceAll(/[A-Z]/gu, (letter) => letter.toLowerCase());

const meansOf = ({ email, verified }: Address) => {
  const [name = "", domain = "", ...more] = email.split("@").map(inLowerCase);

  return verified && more.length === 0 && !email.includes(KELVIN)
    ? [`${name}@${domain}`, domain]
    : [];
};

const matching = (model: Model, owned: readonly Address[]) => {
  const means = new Set(owned.flatMap(meansOf));

  const found = model.rows.filter(
    ([key, role]) => role !== null && means.has(key)
  );

  const emails = found.filter(([key]) => key.includes("@"));
  const nearest = emails.length > 0 ? emails : found;
  const best = nearest.find(([, role]) => role === "member") ?? nearest[0];

  return { best, keys: found.map(([key]) => key) };
};

const byTheList = (
  model: Model,
  who: string,
  owned: readonly Address[],
  opens: boolean
) => {
  const by = model.people[who]?.by ?? null;
  const { best, keys } = matching(model, owned);

  if (by !== null && keys.includes(by)) {
    return { model, session: true };
  }

  const out = isIn(model, who) ? takenOut(model, who) : model;

  return best === undefined
    ? { model: out, session: opens }
    : {
        model: letIn(out, who, best[1] ?? "viewer", best[0]),
        session: true,
      };
};

/**
 * What a sign-in of `who` makes of the hub, and whether it leaves a session. `owned` is what GitHub
 * says of their addresses, or null when it does not say.
 */
export const signedIn = (
  model: Model,
  who: string,
  owned: readonly Address[] | null,
  isInvited: boolean
) => {
  const held = model.people[who];
  const opens = model.door === "requests" || isInvited;

  if (held !== undefined && held.by === null) {
    return { model, session: true };
  }

  const asksWho = model.rows.some(([, role]) => role !== null);

  if (held === undefined && (!asksWho || model.away.includes(who))) {
    return { model, session: opens };
  }

  return owned === null
    ? { model, session: held === undefined && opens }
    : byTheList(model, who, owned, opens);
};

const asOf = (model: Model, now: number) => ({
  ...model,
  away: new Set(model.away),
  requests: Object.fromEntries(
    Object.entries(model.requests).filter(([, expires]) => expires > now)
  ),
});

/** Whether two hold the same at `now`, when a request that ended counts no more. */
export const isSame = (one: Model, other: Model, now: number) =>
  isDeepStrictEqual(asOf(one, now), asOf(other, now));
