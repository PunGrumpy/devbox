import { NO_SOURCE, parse, REPOS } from "./names";

export type MachineId = "box-2" | "desk" | "laptop" | "studio";
export type Agent = "Client" | "Codex" | "Personal" | "Work";

/** One copy of a skill, on one machine. */
export interface Copy {
  /** The agents whose folder has it. */
  readonly sees: readonly Agent[];
  /** What tells one text from another. */
  readonly text: string;
  readonly days: number;
  /** Set where only one account has it, in a folder of its own. */
  readonly own?: Agent;
}

export interface Skill {
  readonly name: string;
  readonly about: string | null;
  /** `owner/repo`, or null where no machine knows. */
  readonly source: string | null;
  /** Whether devbox put it there. */
  readonly byDevbox: boolean;
  readonly files: number;
  readonly kb: number;
  readonly on: Partial<Record<MachineId, Copy>>;
  /** What is wrong with it, in words that end the sentence "It". */
  readonly broken?: string;
}

export interface Place {
  readonly id: MachineId;
  readonly agents: readonly Agent[];
  readonly state: "off" | "old" | "online";
}

const params = new URLSearchParams(location.search);
const asked = params.get("data");

export const PLACES: readonly Place[] = [
  { agents: asked === "few" ? ["Personal"] : ["Personal", "Work", "Client", "Codex"], id: "desk", state: "online" },
  { agents: ["Personal", "Work", "Codex"], id: "laptop", state: "online" },
  { agents: ["Personal", "Codex"], id: "studio", state: "off" },
  { agents: ["Personal"], id: "box-2", state: "old" },
];

export const LOGO_OF: Record<Agent, string> = { Client: "claude", Codex: "codex", Personal: "claude", Work: "claude" };

const hashed = (text: string) => {
  let sum = 7;
  for (const letter of text) {
    sum = (sum * 31 + (letter.codePointAt(0) ?? 0)) % 1_000_003;
  }
  return sum;
};

const UNSEEN = 61;
const NEW: Readonly<Record<string, number>> = {
  "marlowe-client-onboarding": 1,
  "marlowe-estimate": 3,
  "release-hotfix": 4,
  "trace-request": 2,
  "worst-case": 2,
  "home-network": 5,
  "ledger-vat": 6,
  "three-performance": 6,
};
const DIFFERS = new Set(["diff-review", "interface-polish", "plain-words", "marlowe-deploy", "marlowe-review", "release-checklist", "review-security", "notes-from-call", "dockerfile"]);
const CLIENT_ONLY = new Set(["marlowe-client-brief", "survey-summary"]);

const sourced = Object.entries(REPOS).flatMap(([source, text]) => parse(text).map((each) => ({ ...each, source: source as string | null })));
const loose = parse(NO_SOURCE).map((each) => ({ ...each, source: null as string | null }));

const later = [...sourced.filter(({ name }) => name in NEW), ...loose.filter(({ name }) => !CLIENT_ONLY.has(name))]
  .sort((a, b) => (name(b) ? 1 : 0) - (name(a) ? 1 : 0) || hashed(a.name) - hashed(b.name))
  .slice(0, UNSEEN);
function name({ name: called }: { name: string }) {
  return called in NEW || DIFFERS.has(called) && hashed(called) % 2 === 0;
}
const unseen = new Set(later.map((each) => each.name));

const usual = (each: { name: string; about: string; source: string | null }): Skill => {
  const n = hashed(each.name);
  const isOwn = CLIENT_ONLY.has(each.name);
  const days = NEW[each.name] ?? 9 + (n % 160);
  const on: Partial<Record<MachineId, Copy>> = {
    desk: isOwn
      ? { days, own: "Client", sees: ["Client"], text: "a" }
      : { days, sees: unseen.has(each.name) ? ["Personal", "Codex"] : ["Personal", "Work", "Client", "Codex"], text: "a" },
  };
  const isOnLaptop = !isOwn && !(each.name in NEW) && (DIFFERS.has(each.name) || (each.source === null ? n % 100 < 47 : n % 100 < 96));
  if (isOnLaptop) {
    on.laptop = { days: DIFFERS.has(each.name) ? 21 + (n % 30) : days + 3, sees: n % 23 === 0 ? ["Personal", "Codex"] : ["Personal", "Work", "Codex"], text: DIFFERS.has(each.name) ? "b" : "a" };
  }
  if (!isOwn && !(each.name in NEW) && (each.source === null ? n % 100 < 9 : true)) {
    on.studio = { days: days + 20, sees: ["Personal", "Codex"], text: "a" };
  }
  return { about: each.about, byDevbox: each.source !== null, files: 1 + (n % 7), kb: 3 + (n % 31), name: each.name, on, source: each.source };
};

const LAPTOP_ONLY: readonly Skill[] = [
  { about: "Takes a whiteboard photo and turns it into a diagram that can be changed.", byDevbox: true, files: 3, kb: 12, name: "whiteboard-to-diagram", on: { laptop: { days: 12, sees: ["Personal", "Work", "Codex"], text: "a" } }, source: "fennelworks/craft" },
  { about: "Names the files of a photo shoot by place and hour.", byDevbox: false, files: 2, kb: 6, name: "shoot-names", on: { laptop: { days: 40, sees: ["Personal", "Codex"], text: "a" } }, source: null },
  { about: "Turns a code base into a map of what calls what.", byDevbox: true, files: 6, kb: 31, name: "code-map", on: { laptop: { days: 8, sees: ["Personal", "Work", "Codex"], text: "a" } }, source: "northlake/agent-skills" },
];

const LONG =
  "Builds, checks and publishes the whole set of customer documents. Use when a person asks for a proposal, a statement of work, a change request, a status letter or a closing report, in English or in Thai, and also when a file with one of those names is open. ".repeat(4).slice(0, 1000);

const WORST: readonly Skill[] = [
  { about: LONG, byDevbox: false, files: 212, kb: 3410, name: "northwindindustriesholdingscustomeronboardingdocumentsgenerator", on: { desk: { days: 1, sees: ["Personal", "Codex"], text: "a" }, laptop: { days: 90, sees: ["Personal"], text: "b" } }, source: null },
  { about: "ตรวจคำแปลภาษาไทยในหน้าจอ ว่าเว้นวรรคถูกที่ ใช้คำเดียวกันทั้งระบบ และไม่ยาวจนล้นปุ่ม ใช้เมื่อแก้ไฟล์แปลหรือก่อนส่งงานให้ลูกค้าดู", byDevbox: false, files: 2, kb: 9, name: "ตรวจคำแปลหน้าจอให้อ่านรู้เรื่องก่อนส่งลูกค้า", on: { desk: { days: 2, sees: ["Personal"], text: "a" } }, source: null },
  { about: null, byDevbox: false, files: 1, kb: 1, name: "x", on: { desk: { days: 200, sees: ["Personal", "Codex"], text: "a" } }, source: null },
  { about: null, broken: "has no SKILL.md, so no agent reads it", byDevbox: false, files: 4, kb: 18, name: "old-notes", on: { desk: { days: 300, sees: [], text: "a" } }, source: null },
  { about: null, broken: "starts with lines no agent can read, so none opens it", byDevbox: false, files: 1, kb: 4, name: "half-written", on: { desk: { days: 30, sees: [], text: "a" } }, source: null },
  { about: "Links to a folder that is gone.", broken: "is a link to a folder that is gone", byDevbox: false, files: 0, kb: 0, name: "moved-away", on: { desk: { days: 60, sees: [], text: "a" } }, source: null },
  { about: "Everything a very large company agreed on, from a repo with a very long name.", byDevbox: true, files: 40, kb: 512, name: "house-rules", on: { desk: { days: 5, sees: ["Personal", "Work", "Client", "Codex"], text: "a" }, laptop: { days: 5, sees: ["Personal", "Work", "Codex"], text: "a" } }, source: "northwind-industries-holdings-platform/agent-skills-for-every-team-in-the-company-and-its-partners" },
];

export type Dataset = "few" | "many" | "none" | "worst";

export const DATA: Dataset = asked === "worst" || asked === "few" || asked === "none" ? asked : "many";

const MANY = [...sourced, ...loose].map(usual);

export const START: readonly Skill[] = {
  few: MANY.filter(({ name: called }) => ["ask-me-hard", "plain-words", "thai-copy"].includes(called)),
  many: [...MANY, ...LAPTOP_ONLY],
  none: [],
  worst: [...WORST, ...MANY, ...LAPTOP_ONLY],
}[DATA];

/** A thing that is not a skill, as a machine has it. */
export interface Thing {
  readonly id: string;
  readonly name: string;
  readonly kind: "agent" | "app" | "tool";
  readonly version: string;
  readonly byDevbox: boolean;
  readonly odd?: string;
}

const thing = (kind: Thing["kind"], id: string, called: string, version: string, byDevbox = true, odd?: string): Thing => ({ byDevbox, id, kind, name: called, odd, version });

const DESK: readonly Thing[] = [
  thing("agent", "claude", "Claude Code", "2.3.41"),
  thing("agent", "codex", "Codex", "0.98.0"),
  thing("app", "t3", "T3 Code", "0.0.30"),
  thing("app", "rex", "Rex", "0.4.0"),
  thing("app", "agent-browser", "agent-browser", "0.9.1"),
  thing("tool", "node", "Node.js", "26.1.0"),
  thing("tool", "uv", "uv", "0.11.2"),
  thing("tool", "go", "Go", "1.27.1"),
  thing("tool", "jq", "jq", "1.8.1", false),
  thing("tool", "ripgrep", "ripgrep", "15.1.0", false),
  thing("tool", "dive", "dive", "0.13.1", false),
];

export const THINGS: Record<MachineId, readonly Thing[]> = {
  "box-2": [thing("agent", "claude", "Claude Code", "2.3.40"), thing("tool", "node", "Node.js", "24.9.0")],
  desk: DATA === "none" ? [] : DATA === "few" ? DESK.slice(0, 1) : DESK,
  laptop: [thing("agent", "claude", "Claude Code", "2.3.41"), thing("agent", "codex", "Codex", "0.98.0"), thing("app", "t3", "T3 Code", "0.0.30"), thing("tool", "node", "Node.js", "26.1.0"), thing("tool", "pandoc", "pandoc", "3.8", false)],
  studio: [thing("agent", "claude", "Claude Code", "2.3.38"), thing("agent", "codex", "Codex", "0.97.1"), thing("tool", "node", "Node.js", "26.0.0")],
};

export const VERSION = (["A", "B", "C"] as const).find((each) => each === params.get("v")?.toUpperCase()) ?? "C";

/** What skills.sh would answer with. Every owner and name is made up. */
export const FOUND: readonly { ref: string; about: string; installs: number }[] = [
  ["harrowgate/skills@code-tour", "Walks a new person through a code base, file by file.", 48_200],
  ["millrace/agent-kit@code-owners", "Finds who knows a file best.", 12_900],
  ["foxglove-labs/skills@legacy-code", "Changes code that has no tests, one safe step at a time.", 9400],
  ["harrowgate/skills@code-to-diagram", "Draws what a module does.", 7100],
  ["piper-and-co/skills@codemod", "Writes a script that makes the same change in every file.", 5300],
  ["inkwell/docs@code-samples", "Keeps the samples in the docs running.", 1800],
  ["millrace/agent-kit@review-queue", "Sorts open pull requests by how long they have waited.", 22_400],
  ["foxglove-labs/skills@review-diff", "Reads a diff twice: once for what it does, once for what it breaks.", 18_700],
  ["inkwell/docs@review-docs", "Reads the docs as somebody who has five minutes.", 3100],
  ["harborline/docker@docker-slim-down", "Makes an image small without breaking it.", 15_600],
  ["harborline/docker@docker-compose-check", "Reads a compose file and says what would not start.", 8200],
  ["northlake/agent-skills@test-first", "Writes the test before the code, and waits for it to fail.", 61_000],
  ["brackenfield/test-kit@test-names", "Names tests by what they promise.", 2700],
  ["tidemark/postgres-skills@postgres-vacuum", "Says why a table grows and what to do.", 4100],
  ["lanternfish/pdf@pdf-forms", "Makes and fills forms in a PDF.", 33_800],
  ["lanternfish/pdf@pdf-to-text", "Text out of a PDF, in reading order.", 29_500],
  ["orrery-labs/three@shader-notes", "Explains a shader line by line.", 2200],
  ["fennelworks/craft@dark-mode", "Finds what is hard to read in the dark.", 11_300],
  ["ostrand/writing-kit@headlines", "Ten headlines, and why eight of them are bad.", 6900],
  ["saltmarsh/a11y@keyboard-pass", "Uses the page without a mouse.", 9900],
  ["copperline/terraform@terraform-modules", "Cuts a big plan into modules.", 7400],
  ["gullwing/git@git-history", "Tells the story of a file.", 13_200],
  ["gullwing/git@git-rescue", "Gets back work that looked lost.", 40_100],
  ["quillfeather/api-design@api-errors", "Errors that say what to do next.", 5600],
].map(([ref, about, installs]) => ({ about: String(about), installs: Number(installs), ref: String(ref) }));

const called = new Map<string, string>();

/** What stands for a skill in an address: the name of a skill can be private, and an address is kept by the browser. */
export const tokenOf = (name: string) => {
  const token = hashed(name).toString(36).padStart(4, "0");
  called.set(token, name);
  return token;
};

for (const { name: each } of START) {
  tokenOf(each);
}

export const namedBy = (token: string) => called.get(token) ?? token;
