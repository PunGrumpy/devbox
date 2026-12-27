import type { Fields } from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import type { Action } from "./act.ts";

/** What a person may do on this hub. Each role may do all that the one before it may. */
export const Role = Schema.Literals(["viewer", "member", "owner"]);

export type Role = typeof Role.Type;

/** What a person asks of the hub itself, where `Action` is what they ask of a machine. */
export type HubAction =
  | "enroll"
  | "forget"
  | "connect-cloudflare"
  | "disconnect-cloudflare"
  | "take-down"
  | "add-person"
  | "change-role"
  | "remove-person";

const RANK: Readonly<Record<Role, number>> = { viewer: 0, member: 1, owner: 2 };

const member = () => "member" as const;

const owner = () => "owner" as const;

const LEAST: Readonly<Record<Action | HubAction, (fields: Fields) => Role>> = {
  log: member,
  board: member,
  journal: member,
  "project-log": member,
  "restart-unit": member,
  deploy: member,
  "backup-project": member,
  "backup-database": ({ act }) => (act === "dump" ? "member" : "owner"),
  update: owner,
  pair: owner,
  tunnel: owner,
  untunnel: owner,
  apply: owner,
  install: owner,
  leave: owner,
  reboot: owner,
  updates: owner,
  project: owner,
  "remove-project": owner,
  "project-secret": owner,
  database: owner,
  "remove-database": owner,
  enroll: owner,
  forget: owner,
  "connect-cloudflare": owner,
  "disconnect-cloudflare": owner,
  "take-down": owner,
  "add-person": owner,
  "change-role": owner,
  "remove-person": owner,
};

/** The least role that may ask for `action` with `fields`. */
export const leastFor = (action: Action | HubAction, fields: Fields = {}) =>
  LEAST[action](fields);

/** Whether somebody with `role` may do what needs `least`. */
export const reaches = (role: Role, least: Role) => RANK[role] >= RANK[least];
