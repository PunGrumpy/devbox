import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import { jsonIn, settle } from "@/lib/ops";
import { ROLES } from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { WAIT_MS } from "@/lib/wait";

const PEOPLE_PATH = "/api/people";

const HTTP_OK = 200;
const HTTP_CREATED = 201;

const personSchema = z.object({
  id: z.string(),
  login: z.string().nullable(),
  role: z.enum(ROLES),
});

/** `login` is null for an owner the hub knows by id alone, until GitHub says it. */
export type Person = z.infer<typeof personSchema>;

const listSchema = z.object({ people: z.array(personSchema) });

const LOGIN = /^[A-Za-z0-9][\w-]{0,99}$/u;

export const loginIn = (typed: string) => {
  const login = typed.trim().replace(/^@/u, "");

  return LOGIN.test(login) ? login : null;
};

export const personName = ({ id, login }: Pick<Person, "id" | "login">) =>
  login ?? `GitHub id ${id}`;

export const requestPeople = async (request: FetchLike = askOnce) =>
  await settle(
    request(PEOPLE_PATH, {
      cache: "no-store",
      signal: AbortSignal.timeout(WAIT_MS.people),
    }),
    (status, _, body) => {
      const list = listSchema.safeParse(jsonIn(body));

      return status === HTTP_OK && list.success ? list.data.people : null;
    },
    "The hub did not say who may use it."
  );

const change = (method: string, body?: Record<string, string>) =>
  ({
    method,
    body: body === undefined ? null : JSON.stringify(body),
    cache: "no-store",
    headers: { "content-type": "application/json" },
    signal: AbortSignal.timeout(WAIT_MS.people),
  }) satisfies RequestInit;

const pathOf = ({ id }: Pick<Person, "id">) =>
  `${PEOPLE_PATH}/${encodeURIComponent(id)}`;

const LOOK = "The list below shows whether it did.";

export const requestAdd = async (
  login: string,
  role: Role,
  request: FetchLike = askOnce
) =>
  await settle(
    request(PEOPLE_PATH, change("POST", { login, role })),
    (status) =>
      status === HTTP_CREATED
        ? `${login} may use this hub now. They sign in with GitHub.`
        : null,
    `The hub did not add ${login}.`,
    `may have added ${login}. ${LOOK}`
  );

export const requestRole = async (
  person: Person,
  role: Role,
  request: FetchLike = askOnce
) =>
  await settle(
    request(pathOf(person), change("PUT", { role })),
    (status) => (status === HTTP_OK ? role : null),
    `The hub did not change what ${personName(person)} may do.`,
    `may have changed what ${personName(person)} may do. ${LOOK}`
  );

export const requestLeave = async (
  person: Person,
  request: FetchLike = askOnce
) =>
  await settle(
    request(pathOf(person), change("DELETE")),
    (status) => (status === HTTP_OK ? person.id : null),
    `The hub did not remove ${personName(person)}.`,
    `may have removed ${personName(person)}. ${LOOK}`
  );

export const leaveQuestion = (person: Person, isYou: boolean) => {
  const kept =
    "A one-time code already made still works for its 10 minutes, and a device paired with T3 Code stays paired.";

  return isYou
    ? `Remove yourself from this hub? This page signs you out, and only another owner can let you back in. ${kept}`
    : `Remove ${personName(person)} from this hub? They can use it no more. ${kept}`;
};

export const lowerQuestion = (role: Role) =>
  `Make yourself a ${role}? Only another owner can make you an owner again.`;
