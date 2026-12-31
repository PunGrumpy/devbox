import type { Fields } from "@devbox/machine/signed.ts";
import { T3_UNIT, UNIT } from "@devbox/machine/unit-names.ts";
import { Schema } from "effect";

import type { Action } from "./act.ts";

/** Each role may do all that the one before it may. */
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
  | "remove-person"
  | "add-invite"
  | "remove-invite"
  | "add-allowed"
  | "remove-allowed"
  | "change-door"
  | "accept-request"
  | "refuse-request"
  | "add-agent-token"
  | "change-agent-token"
  | "replace-agent-token"
  | "remove-agent-token"
  | "add-notice-place"
  | "change-notice-place"
  | "test-notice-place"
  | "remove-notice-place"
  | "read-dotfiles"
  | "add-dotfiles"
  | "save-dotfiles"
  | "remove-dotfiles"
  | "code-for-dotfiles"
  | "setups"
  | "setup-changes"
  | "add-setup"
  | "change-setup"
  | "remove-setup"
  | "give"
  | "cancel-wait";

const RANK: Readonly<Record<Role, number>> = { viewer: 0, member: 1, owner: 2 };

const viewer = () => "viewer" as const;

const member = () => "member" as const;

const owner = () => "owner" as const;

const T3_UNITS: ReadonlySet<string> = new Set([UNIT, T3_UNIT]);

const USER_MANAGER = /^user@.*\.service$/u;

const holdsT3Log = (unit = "") => T3_UNITS.has(unit) || USER_MANAGER.test(unit);

const LEAST: Readonly<Record<Action | HubAction, (fields: Fields) => Role>> = {
  log: member,
  board: member,
  journal: ({ unit }) => (holdsT3Log(unit) ? "owner" : "member"),
  "project-log": member,
  "restart-unit": member,
  deploy: member,
  "backup-project": member,
  "backup-database": ({ act }) => (act === "dump" ? "member" : "owner"),
  "backup-memory": ({ act }) => (act === "run" ? "member" : "owner"),
  update: owner,
  pair: owner,
  tunnel: owner,
  untunnel: owner,
  apply: owner,
  copy: owner,
  "sign-in": owner,
  install: owner,
  leave: owner,
  reboot: owner,
  updates: owner,
  clean: owner,
  link: owner,
  aside: owner,
  project: owner,
  "remove-project": owner,
  "project-secret": owner,
  database: owner,
  "remove-database": owner,
  connections: owner,
  enroll: owner,
  forget: owner,
  "connect-cloudflare": owner,
  "disconnect-cloudflare": owner,
  "take-down": owner,
  "add-person": owner,
  "change-role": owner,
  "remove-person": owner,
  "add-invite": owner,
  "remove-invite": owner,
  "add-allowed": owner,
  "remove-allowed": owner,
  "change-door": owner,
  "accept-request": owner,
  "refuse-request": owner,
  "add-agent-token": owner,
  "change-agent-token": owner,
  "replace-agent-token": owner,
  "remove-agent-token": owner,
  "add-notice-place": owner,
  "change-notice-place": owner,
  "test-notice-place": owner,
  "remove-notice-place": owner,
  "read-dotfiles": owner,
  "add-dotfiles": owner,
  "save-dotfiles": owner,
  "remove-dotfiles": owner,
  "code-for-dotfiles": owner,
  setups: viewer,
  "setup-changes": viewer,
  "add-setup": owner,
  "change-setup": owner,
  "remove-setup": owner,
  give: owner,
  "cancel-wait": owner,
};

/**
 * T3 Code prints its pairing link to its journal, so reading that takes the role that pairing does.
 * The journal of `user@<uid>.service` holds what every service of that user logs, T3 Code's too.
 */
export const leastFor = (action: Action | HubAction, fields: Fields = {}) =>
  LEAST[action](fields);

export const reaches = (role: Role, least: Role) => RANK[role] >= RANK[least];
