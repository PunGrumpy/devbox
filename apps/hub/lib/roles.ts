/** What a person may do on this hub. Each role may do all that the one before it may. */
export const ROLES = ["viewer", "member", "owner"] as const;

export type Role = (typeof ROLES)[number];

interface Fields {
  readonly act?: "dump" | "run";
  readonly unit?: string;
}

const T3_UNITS: ReadonlySet<string> = new Set([
  "devbox.service",
  "t3code.service",
]);

const USER_MANAGER = /^user@.*\.service$/u;

const holdsT3Log = (unit = "") => T3_UNITS.has(unit) || USER_MANAGER.test(unit);

const member = () => "member" as const;

const owner = () => "owner" as const;

const viewer = () => "viewer" as const;

// WARNING: the hub decides, in packages/cli/src/hub/roles.ts, and roles.test.ts holds this to it.
const LEAST = {
  "accept-request": owner,
  "add-agent-token": owner,
  "add-allowed": owner,
  "add-dotfiles": owner,
  "add-invite": owner,
  "add-notice-place": owner,
  "add-person": owner,
  "add-setup": owner,
  apply: owner,
  aside: owner,
  "backup-database": ({ act }) => (act === "dump" ? "member" : "owner"),
  "backup-memory": ({ act }) => (act === "run" ? "member" : "owner"),
  "backup-project": member,
  board: member,
  "cancel-wait": owner,
  "change-agent-token": owner,
  "change-door": owner,
  "change-notice-place": owner,
  "change-role": owner,
  "change-setup": owner,
  clean: owner,
  "code-for-dotfiles": owner,
  "connect-cloudflare": owner,
  connections: owner,
  copy: owner,
  database: owner,
  deploy: member,
  "disconnect-cloudflare": owner,
  enroll: owner,
  forget: owner,
  give: owner,
  install: owner,
  journal: ({ unit }) => (holdsT3Log(unit) ? "owner" : "member"),
  leave: owner,
  link: owner,
  log: member,
  pair: owner,
  project: owner,
  "project-log": member,
  "project-secret": owner,
  "read-dotfiles": owner,
  reboot: owner,
  "refuse-request": owner,
  "remove-agent-token": owner,
  "remove-allowed": owner,
  "remove-database": owner,
  "remove-dotfiles": owner,
  "remove-invite": owner,
  "remove-notice-place": owner,
  "remove-person": owner,
  "remove-project": owner,
  "remove-setup": owner,
  "replace-agent-token": owner,
  "restart-unit": member,
  "save-dotfiles": owner,
  "setup-changes": viewer,
  setups: viewer,
  "sign-in": owner,
  "take-down": owner,
  "test-notice-place": owner,
  tunnel: owner,
  untunnel: owner,
  update: owner,
  updates: owner,
} as const satisfies Record<string, (fields: Fields) => Role>;

export type Ask = keyof typeof LEAST;

export const leastFor = (ask: Ask, fields: Fields = {}) => LEAST[ask](fields);

/** Where the hub did not say the role, the page offers everything and the hub decides. */
export const may = (
  role: Role | null | undefined,
  ask: Ask,
  fields: Fields = {}
) =>
  role === null ||
  role === undefined ||
  ROLES.indexOf(role) >= ROLES.indexOf(leastFor(ask, fields));

/** Why a person with `role` may not have `what`, such as `Reading a journal`. */
export const roleSentence = (
  what: string,
  least: Role,
  role: Role,
  verb: "take" | "takes" = "takes"
) =>
  `${what} ${verb} the role of ${least}, and yours is ${role}. An owner of this hub can change it.`;

export const ROLE_LABEL = {
  member: "Member",
  owner: "Owner",
  viewer: "Viewer",
} satisfies Record<Role, string>;

export const ROLE_OPTIONS = ROLES.map((role) => ({
  key: role,
  label: ROLE_LABEL[role],
  value: role,
}));

export const roleNamed = (name: string) => ROLES.find((role) => role === name);

export const ROLE_ABOUT = {
  member:
    "Also reads logs and Boards, deploys and rolls back, backs up now, and restarts a service.",
  owner: "Does everything this page does, and lets people in.",
  viewer:
    "Sees machines, projects, databases, the record and who may use the hub.",
} satisfies Record<Role, string>;
