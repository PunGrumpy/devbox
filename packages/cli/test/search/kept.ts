import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import { chosenHere } from "@devbox/daemon/chosen.ts";
import { AGENTS } from "@devbox/machine/agent-list.ts";
import type { AgentId } from "@devbox/machine/agent-list.ts";
import { agentBin } from "@devbox/machine/agents.ts";
import { pathsOf } from "@devbox/machine/config.ts";
import { setupMarker } from "@devbox/machine/setting-up.ts";
import type { ToolId } from "@devbox/machine/tool-list.ts";
import { miseName } from "@devbox/machine/tools.ts";
import { constUndefined } from "effect/Function";

import { recordedUp, recordFile, write } from "../support/files.ts";
import { makeMachine } from "../support/host.ts";
import type { FakeMachine } from "../support/host.ts";
import { devboxInTrouble, runWith } from "../support/run.ts";
import type { Trouble } from "../support/run.ts";
import type { Random, Search } from "./search.ts";

const AGENT_IDS = ["claude", "codex", "devin", "opencode"] as const;

const TOOL_IDS = ["node", "python", "go", "rust"] as const;

const ONCE_GIVEN = new Set<string>(["claude", "codex", "go", "rust"]);

const LISTS = ["agents", "tools"] as const;

type List = (typeof LISTS)[number];

const IDS = { agents: AGENT_IDS, tools: TOOL_IDS } as const;

type Id = (typeof AGENT_IDS)[number] | (typeof TOOL_IDS)[number];

const ALL_IDS = [...AGENT_IDS, ...TOOL_IDS] as const;

const isAgent = (id: string): id is (typeof AGENT_IDS)[number] =>
  AGENT_IDS.some((each) => each === id);

const isTool = (id: string): id is (typeof TOOL_IDS)[number] =>
  TOOL_IDS.some((each) => each === id);

const FROM_NPM = ["codex", "opencode"] as const;

const PLACES = ["data", "data", "data", "theirs", "half", "gone"] as const;

const DAMAGED = ["", "not json", '{"agents": "claude", "tools": 3}'] as const;

type Step =
  | { readonly do: "ran"; readonly whole: boolean; readonly noSetup: boolean }
  | {
      readonly do: "has";
      readonly id: Id;
      readonly place: (typeof PLACES)[number];
      readonly notedByDevbox: boolean;
    }
  | { readonly do: "saved"; readonly list: List; readonly ids: readonly Id[] }
  | {
      readonly do: "damaged";
      readonly list: List;
      readonly file: "saved" | "installed";
      readonly text: string;
    }
  | {
      readonly do: "volume";
      readonly homeRebuilt: boolean;
      readonly newPath: boolean;
    }
  | { readonly do: "links to the home" }
  | { readonly do: "t3 code" }
  | { readonly do: "logs" }
  | {
      readonly do: "another still installs";
      readonly ids: readonly (typeof TOOL_IDS)[number][];
    }
  | {
      readonly do: "another updates";
      readonly ids: readonly (typeof FROM_NPM)[number][];
      readonly backAt: number;
    }
  | { readonly do: "another ends at the first look" }
  | { readonly do: "names"; readonly list: List; readonly ids: readonly Id[] }
  | { readonly do: "removes"; readonly id: Id }
  | { readonly do: "moves" }
  | { readonly do: "stops"; readonly trouble: Trouble };

type Of<Kind extends Step["do"]> = Extract<Step, { readonly do: Kind }>;

const lastOf = <Kind extends Step["do"]>(steps: readonly Step[], kind: Kind) =>
  steps.findLast((step): step is Of<Kind> => step.do === kind);

const allOf = <Kind extends Step["do"]>(steps: readonly Step[], kind: Kind) =>
  steps.filter((step): step is Of<Kind> => step.do === kind);

const inOrder = (list: List, ids: readonly string[]) =>
  IDS[list].filter((id) => ids.includes(id));

const filesOf = (
  steps: readonly Step[],
  things: ReadonlyMap<Id, Of<"has">>
) => {
  const damaged = (list: List, file: "saved" | "installed") =>
    allOf(steps, "damaged").findLast(
      (step) => step.list === list && step.file === file
    )?.text ?? null;

  const savedIn = (list: List) =>
    damaged(list, "saved") === null
      ? (allOf(steps, "saved").findLast((step) => step.list === list)?.ids ??
        null)
      : null;

  const notedIn = (list: List) =>
    damaged(list, "installed") === null
      ? inOrder(
          list,
          [...things.values()].flatMap(({ id, notedByDevbox }) =>
            notedByDevbox ? [id] : []
          )
        )
      : [];

  return { damaged, savedIn, notedIn };
};

const otherOf = (
  steps: readonly Step[],
  things: ReadonlyMap<Id, Of<"has">>
) => {
  const installs = lastOf(steps, "another still installs");
  const updates = lastOf(steps, "another updates");

  return installs === undefined && updates === undefined
    ? undefined
    : {
        tools: installs?.ids ?? [],
        aside: (updates?.ids ?? []).filter(
          (id) => things.get(id)?.place === "data"
        ),
        backAt: updates?.backAt ?? 1,
        endsAtFirstLook:
          lastOf(steps, "another ends at the first look") !== undefined,
      };
};

const oldOf = (steps: readonly Step[]) => {
  const things = new Map(
    allOf(steps, "has").map((step) => [step.id, step] as const)
  );

  const files = filesOf(steps, things);
  const ran = lastOf(steps, "ran");
  const volume = lastOf(steps, "volume");
  const homeRebuilt = volume?.homeRebuilt === true;
  const newPath = homeRebuilt && volume.newPath;
  const isRecorded = ran !== undefined && !homeRebuilt;

  const hasT3 =
    lastOf(steps, "t3 code") !== undefined &&
    (ran !== undefined || volume === undefined);

  const isKnownToRun = isRecorded || (hasT3 && volume !== undefined);
  const other = isRecorded ? otherOf(steps, things) : undefined;
  const isTheirs = (id: Id) => things.get(id)?.place === "theirs";

  const wentWithHome = (id: Id) => isTool(id) && homeRebuilt && isTheirs(id);

  const isHere = (id: Id) =>
    (things.get(id)?.place ?? "gone") !== "gone" && !wentWithHome(id);

  const isNoted = (list: List, id: Id) =>
    files.notedIn(list).some((each) => each === id);

  const isLost = (id: Id) => newPath && (id === "claude" || id === "rust");

  const isWhole = (id: Id) =>
    ["data", "theirs"].includes(things.get(id)?.place ?? "gone") && !isLost(id);

  const isThere = (list: List, id: Id) =>
    isHere(id) ||
    (isAgent(id) && isNoted(list, id)) ||
    other?.tools.some((each) => each === id) === true;

  const mayBeDevboxs = (list: List, id: Id) =>
    (isKnownToRun && ONCE_GIVEN.has(id)) || isNoted(list, id);

  const hadIn = (list: List, isOtherOver: boolean) =>
    inOrder(
      list,
      files.savedIn(list) ??
        IDS[list]
          .filter((id) => mayBeDevboxs(list, id))
          .filter(
            (id) => (other !== undefined && !isOtherOver) || isThere(list, id)
          )
    );

  return {
    ...files,
    things,
    ran,
    hasT3,
    isRecorded,
    isRecordWhole: isRecorded && ran.whole,
    homeRebuilt,
    isLost,
    isAskedAbout: (id: Id) => isTool(id) || other !== undefined || isWhole(id),
    isLinked:
      volume === undefined && lastOf(steps, "links to the home") !== undefined,
    other,
    isTheirs,
    isHere,
    isAside: (id: Id) => other?.aside.some((each) => each === id) === true,
    hasLogs: ran !== undefined || lastOf(steps, "logs") !== undefined,
    hadIn: (list: List) => hadIn(list, other?.endsAtFirstLook === true),
    hadAtFirst: (list: List) => hadIn(list, false),
  };
};

type Old = ReturnType<typeof oldOf>;

const configIn = (data: string, name: string) =>
  path.join(data, ".config/devbox", name);

const binOf = (id: AgentId) =>
  AGENTS.find((agent) => agent.id === id)?.bin ?? id;

const installsOf = (data: string, id: ToolId) =>
  path.join(data, ".local/share/mise/installs", miseName(id));

const OTHER = { pid: 4021, argv: ["bun", "devbox", "serve"] };

const latest = (ids: readonly ToolId[]) =>
  ids.map((id) => `${miseName(id)} = "latest"\n`).join("");

const linkRust = (data: string, was: string) => {
  const version = path.join(installsOf(data, "rust"), "1.0.0");

  if (!existsSync(version)) {
    mkdirSync(path.dirname(version), { recursive: true });
    rmSync(version, { force: true });
    symlinkSync(path.join(was, ".cargo/bin"), version);
  }
};

const placeVersion = (data: string, id: ToolId, was: string) => {
  const version = path.join(installsOf(data, id), "1.0.0");

  if (id !== "rust") {
    mkdirSync(version, { recursive: true });

    return;
  }

  mkdirSync(path.join(data, ".cargo/bin"), { recursive: true });
  linkRust(data, was);
};

const placeTools = (home: string, data: string, old: Old) => {
  const tools = [...old.things.values()].flatMap(({ id, place }) =>
    isTool(id) ? [{ id, place }] : []
  );

  const at = (wanted: string) =>
    tools.flatMap(({ id, place }) => (place === wanted ? [id] : []));

  for (const [file, ids] of [
    ["config.toml", at("data")],
    ["conf.d/ops.toml", at("theirs")],
  ] as const) {
    if (ids.length > 0 && !old.homeRebuilt) {
      write(path.join(home, ".config/mise", file), `[tools]\n${latest(ids)}`);
    }
  }

  for (const id of [...at("data"), ...at("half")]) {
    placeVersion(data, id, old.isLost(id) ? path.join(home, "../was") : data);
  }

  if (at("gone").includes("rust")) {
    linkRust(data, data);
  }
};

const placeAgents = (m: FakeMachine, data: string, old: Old) => {
  for (const { id, place } of old.things.values()) {
    const isLost = place === "half" || (place === "data" && old.isLost(id));

    if (isAgent(id) && place === "data" && !isLost && !old.isAside(id)) {
      write(agentBin(data, id), "from before");
    }

    if (isAgent(id) && place === "theirs") {
      m.binaries.add(binOf(id));
    }

    if (isAgent(id) && isLost) {
      symlinkSync(path.join(m.base, "gone", binOf(id)), agentBin(data, id));
    }
  }
};

const listText = (list: List, ids: readonly Id[] | null) =>
  ids === null ? null : JSON.stringify({ [list]: ids });

const writeLists = (data: string, old: Old) => {
  for (const list of LISTS) {
    const noted = old.notedIn(list);

    const texts = {
      [`${list}.json`]:
        old.damaged(list, "saved") ?? listText(list, old.savedIn(list)),
      [`installed-${list}.json`]:
        old.damaged(list, "installed") ??
        listText(list, noted.length === 0 ? null : noted),
    };

    for (const [name, text] of Object.entries(texts)) {
      if (text !== null) {
        write(configIn(data, name), text);
      }
    }
  }
};

const build = (steps: readonly Step[], old: Old) => {
  const m = makeMachine({
    userBus: true,
    binaries: new Set(["npm", "gh", "zsh"]),
  });

  const isHome = lastOf(steps, "volume") === undefined && !old.isLinked;
  const data = isHome ? m.home : path.join(m.base, "one");
  const moved = path.join(m.base, "two");
  const noSetup = old.ran?.noSetup === true ? ["--no-setup"] : [];
  const flags = [...(isHome ? [] : ["--data", data]), ...noSetup];

  if (old.isLinked) {
    symlinkSync(m.home, data);
  }

  for (const dir of [m.home, data, moved]) {
    write(path.join(dir, ".local/bin/mise"));
  }

  placeTools(m.home, data, old);
  placeAgents(m, data, old);
  writeLists(data, old);

  if (old.hasLogs) {
    mkdirSync(path.join(data, ".devbox-logs/runs"), { recursive: true });
  }

  if (old.hasT3) {
    write(pathsOf(data).t3Package, '{"version":"0.0.0"}');
  }

  if (old.isRecorded) {
    const record = {
      data,
      name: "edge-7",
      port: 3773,
      baseDir: path.join(data, ".t3"),
      t3: path.join(data, ".local/bin/t3"),
      up: flags,
    };

    write(
      recordFile(m),
      old.isRecordWhole ? JSON.stringify(record) : "not json"
    );
  }

  if (old.other !== undefined) {
    m.processes.push(OTHER);
    write(setupMarker(data), JSON.stringify(OTHER));
  }

  const isMoved = old.isRecordWhole && lastOf(steps, "moves") !== undefined;

  return {
    m,
    data,
    flags: isMoved ? [...noSetup, "--data", moved] : flags,
    goesTo: isMoved ? moved : data,
  };
};

type Built = ReturnType<typeof build>;

const putBack = (data: string, { other }: Old) => {
  for (const id of other?.aside ?? []) {
    if (!existsSync(agentBin(data, id))) {
      write(agentBin(data, id), "npm put it back");
    }
  }
};

const npmEndsDuring = ({ m, data }: Built, old: Old) => {
  let commands = 0;

  m.respond = () => {
    commands += 1;

    if (commands === old.other?.backAt && m.processes.includes(OTHER)) {
      putBack(data, old);
    }
  };

  return () => commands >= (old.other?.backAt ?? 1);
};

const otherEnds = ({ m, data }: Built, old: Old, isNpmOver: boolean) => {
  const { isTheirs, other } = old;
  m.respond = constUndefined;

  if (other === undefined || !m.processes.includes(OTHER)) {
    return;
  }

  m.processes = m.processes.filter((each) => each !== OTHER);

  if (!isNpmOver) {
    putBack(data, old);
  }

  const file = path.join(m.home, ".config/mise/config.toml");
  const before = existsSync(file) ? readFileSync(file, "utf-8") : "[tools]\n";

  const ids = other.tools
    .filter((id) => !isTheirs(id))
    .filter((id) => !before.includes(`${miseName(id)} = `));

  write(file, `${before}${latest(ids)}`);

  for (const id of ids) {
    placeVersion(data, id, data);
  }
};

const endsAtFirstLook = (built: Built, old: Old) => {
  const { m } = built;
  let isSeen = false;
  let running = m.processes;

  Object.defineProperty(m, "processes", {
    get: () => {
      if (!isSeen) {
        isSeen = true;
        otherEnds(built, old, false);
      }

      return running;
    },
    set: (next: typeof running) => {
      running = next;
    },
  });

  return () => true;
};

const hasTool = (data: string, id: ToolId) => {
  const dir = installsOf(data, id);

  return (
    existsSync(dir) &&
    readdirSync(dir).some((version) => existsSync(path.join(dir, version)))
  );
};

const onDisk = ({ m, data, goesTo }: Built) => {
  const isOn = (id: Id) =>
    [data, goesTo].some((dir) =>
      isAgent(id) ? existsSync(agentBin(dir, id)) : hasTool(dir, id)
    );

  return new Set(
    ALL_IDS.filter(
      (id) => isOn(id) || (isAgent(id) && m.binaries.has(binOf(id)))
    )
  );
};

const idsIn = (file: string, list: List) => {
  const text = existsSync(file) ? readFileSync(file, "utf-8") : "none";

  return IDS[list].filter((id) => text.includes(`"${id}"`)).join(",");
};

const everything = (root: string) =>
  readdirSync(root, { recursive: true, encoding: "utf-8" })
    .toSorted()
    .map((file) => {
      const at = path.join(root, file);
      const stat = lstatSync(at);

      if (stat.isSymbolicLink()) {
        return `${file} -> ${readlinkSync(at)}`;
      }

      return stat.isFile()
        ? `${file}: ${readFileSync(at, "utf-8")}`
        : `${file}/`;
    })
    .join("\n");

const wordsOf = (ids: readonly string[]) => ids.join(",") || "none";

const askedOf = (steps: readonly Step[], old: Old) => {
  const removed = allOf(steps, "removes").map(({ id }) => id);
  const staying = (id: Id) => !removed.includes(id);

  const named = (list: List) =>
    allOf(steps, "names")
      .findLast((step) => step.list === list)
      ?.ids.filter(staying);

  const chosen = (list: List) =>
    inOrder(list, named(list) ?? old.hadIn(list).filter(staying));

  const isNamed = (list: List) => named(list) !== undefined;

  return {
    removed,
    chosen,
    isNamed,
    leavesOut: LISTS.filter(isNamed).some((list) =>
      old
        .hadAtFirst(list)
        .filter(staying)
        .filter(old.isAskedAbout)
        .some((id) => !chosen(list).some((each) => each === id))
    ),
    flags: [
      ...LISTS.filter(isNamed).flatMap((list) => [
        `--${list}`,
        wordsOf(chosen(list)),
      ]),
      ...(removed.length === 0 ? [] : ["--remove", removed.join(",")]),
    ],
  };
};

interface Case {
  readonly old: Old;
  readonly asked: ReturnType<typeof askedOf>;
  readonly built: Built;
  readonly before: ReadonlySet<Id>;
}

const spokeWrong = async ({ built: { m }, old }: Case) => {
  if (!old.isRecordWhole) {
    return null;
  }

  const { value: said } = await runWith(m, chosenHere(m.home));

  return LISTS.some(
    (list) => said[list].join(",") !== old.hadAtFirst(list).join(",")
  )
    ? "the spoke says another choice than the machine has"
    : null;
};

const thingWrong = (
  { asked, before, old }: Case,
  after: ReadonlySet<Id>,
  list: List,
  id: Id,
  chosen: readonly Id[]
) => {
  const isChosen = chosen.includes(id);
  const savedWithout = old.savedIn(list) !== null && !isChosen;
  const mayGo = savedWithout || asked.removed.includes(id);
  const mayCome = isChosen || old.other?.tools.some((each) => each === id);
  const isInstalled = isAgent(id) || old.ran?.noSetup !== true;

  if (after.has(id)) {
    return before.has(id) || mayCome === true
      ? null
      : `one of the ${list} came that nobody asked for`;
  }

  if (before.has(id) && !mayGo) {
    return `one of the ${list} is gone`;
  }

  return isChosen && isInstalled && !old.isTheirs(id)
    ? `one of the chosen ${list} is not there`
    : null;
};

const foundAfterKill = ({ asked, built, old }: Case, list: List) => {
  const textOf = (name: string) => {
    const file = configIn(built.data, name);

    return existsSync(file) ? readFileSync(file, "utf-8") : null;
  };

  if (
    old.other === undefined ||
    asked.isNamed(list) ||
    old.savedIn(list) !== null ||
    textOf(`${list}.json`) !== old.damaged(list, "saved")
  ) {
    return null;
  }

  const installed = `installed-${list}.json`;

  const noted =
    list === "tools" || textOf(installed) === old.damaged(list, "installed")
      ? ""
      : (textOf(installed) ?? "");

  return (id: Id) =>
    old.isHere(id) ||
    noted.includes(`"${id}"`) ||
    old.other?.tools.some((each) => each === id) === true;
};

type Found = ReturnType<typeof foundAfterKill>;

const listWrong = (one: Case, list: List, found: Found) => {
  const chosen = one.asked.chosen(list).filter((id) => found?.(id) ?? true);
  const saved = idsIn(configIn(one.built.goesTo, `${list}.json`), list);

  if (saved !== chosen.join(",")) {
    return `the saved ${list} are not what the machine had`;
  }

  const after = onDisk(one.built);

  return (
    IDS[list]
      .map((id) => thingWrong(one, after, list, id, chosen))
      .find((why) => why !== null) ?? null
  );
};

const broken = async (steps: readonly Step[]) => {
  const old = oldOf(steps);
  const built = build(steps, old);
  const asked = askedOf(steps, old);

  const before = new Set([...onDisk(built), ...(old.other?.aside ?? [])]);
  const one = { old, asked, built, before } satisfies Case;
  const { m, flags } = built;
  const env = { HOME: m.home, PATH: "/usr/bin:/bin" };

  const up = async (args: readonly string[], trouble?: Trouble) =>
    await devboxInTrouble(m, env, ["up", ...args], trouble);

  const spoke = await spokeWrong(one);

  if (spoke !== null) {
    return spoke;
  }

  if (asked.leavesOut) {
    const files = everything(m.base);
    const { code } = await up([...flags, ...asked.flags]);

    return code !== 0 && everything(m.base) === files
      ? null
      : "it does not stop to ask before it takes off what nobody named";
  }

  const isNpmOver =
    old.other?.endsAtFirstLook === true
      ? endsAtFirstLook(built, old)
      : npmEndsDuring(built, old);

  const first = await up(
    [...flags, ...asked.flags],
    lastOf(steps, "stops")?.trouble
  );

  if (first.code !== null && first.code !== 0) {
    return `the first run ended with ${first.code}`;
  }

  const found = {
    agents: first.code === null ? foundAfterKill(one, "agents") : null,
    tools: first.code === null ? foundAfterKill(one, "tools") : null,
  };

  otherEnds(built, old, isNpmOver());

  const again = [...flags, ...asked.flags];
  const second = await up(first.code === null ? again : recordedUp(m));

  if (second.code !== 0) {
    return "the second run failed";
  }

  const list = LISTS.map((each) => listWrong(one, each, found[each])).find(
    (why) => why !== null
  );

  if (list !== undefined) {
    return list;
  }

  const settled = everything(m.base);
  const third = await up(recordedUp(m));

  return third.code === 0 &&
    third.err.includes("No changes.") &&
    everything(m.base) === settled
    ? null
    : "a run after the second still changes something";
};

const some = <T>(random: Random, from: readonly T[], of: number) =>
  from.filter(() => random.chance(of));

/**
 * Two runs of `devbox up` on a machine an older devbox left leave everything that was there, bring
 * nothing nobody asked for, and save what the machine has as its choice, whether or not the first
 * one is killed on the way. A third changes nothing. What devbox noted as its own and a saved list
 * leaves out comes off, as it always did, and so does what `--remove` names. A run that names a list
 * without something the machine has changes nothing, as there is nobody to ask. The spoke says the
 * same choice before the first run as `devbox up` goes on with.
 *
 * `ran` is a `devbox up` before, whose record may not be whole. A thing is in `data`, where devbox
 * puts it, or in the person's own place (`theirs`): on PATH, or in mise's `conf.d`. One that is
 * `half` there is a launcher that leads nowhere since the data moved, or a tool mise's config does
 * not name, and one that is `gone` was there once: of Rust its link is left. A `volume` holds the data, and the home beside it
 * may be a new one, as an Upstash Box has after each rebuild: `t3 code` in it is what then tells of
 * the run before. On a `newPath` what links to its whole path there leads nowhere: Rust, and Claude
 * Code. The data may also be a link to the home. `logs` are there before any run where `devboxd` or
 * the Upstash script made them. One process may still install the tools of the run before, or update
 * the agents: npm moves the command of one aside, and puts it back at command `backAt` of the first
 * run, or when that ends. It may also end as the first run looks for it, which then goes by the disk.
 * No run asks about an agent that is not there.
 */
export const kept: Search<Step> = {
  steps: (random) => {
    const maybe = (of: number, step: () => Step) =>
      random.chance(of) ? [step()] : [];

    const listed = (of: number, step: (list: List) => Step) =>
      LISTS.flatMap((list) => maybe(of, () => step(list)));

    return [
      ...maybe(0.75, () => ({
        do: "ran",
        whole: random.chance(0.85),
        noSetup: random.chance(0.2),
      })),
      ...some(random, ALL_IDS, 0.5).map(
        (id) =>
          ({
            id,
            do: "has",
            place: random.pick(PLACES),
            notedByDevbox: random.chance(0.6),
          }) satisfies Step
      ),
      ...listed(0.25, (list) => ({
        list,
        do: "saved",
        ids: some(random, IDS[list], 0.4),
      })),
      ...listed(0.15, (list) => ({
        list,
        do: "damaged",
        file: random.pick(["saved", "saved", "installed"]),
        text: random.pick(DAMAGED),
      })),
      ...maybe(0.35, () => ({
        do: "volume",
        homeRebuilt: random.chance(0.4),
        newPath: random.chance(0.4),
      })),
      ...maybe(0.25, () => ({ do: "links to the home" })),
      ...maybe(0.5, () => ({ do: "t3 code" })),
      ...maybe(0.3, () => ({ do: "logs" })),
      ...maybe(0.15, () => ({
        do: "another still installs",
        ids: some(random, ["go", "rust"], 0.6),
      })),
      ...maybe(0.3, () => ({
        do: "another updates",
        ids: some(random, FROM_NPM, 0.7),
        backAt: 1 + random.int(40),
      })),
      ...maybe(0.5, () => ({ do: "another ends at the first look" })),
      ...listed(0.1, (list) => ({
        list,
        do: "names",
        ids: some(random, IDS[list], 0.6),
      })),
      ...maybe(0.15, () => ({
        do: "removes",
        id: random.pick(ALL_IDS),
      })),
      ...maybe(0.2, () => ({ do: "moves" })),
      ...maybe(0.5, () => ({
        do: "stops",
        trouble: {
          how: "kill",
          at: 1 + random.int(45),
          half: random.chance(0.3),
        },
      })),
    ];
  },
  broken,
};
