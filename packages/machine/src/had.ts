import { Effect, FileSystem, Option } from "effect";

import type { AgentId } from "./agent-list.ts";
import {
  AGENT_REGISTRY,
  agentBin,
  normalize,
  presentAgents,
  readSavedAgents,
} from "./agents.ts";
import { readInstalled } from "./choice.ts";
import type { Had, Registry } from "./choice.ts";
import { machineFile, pathsOf } from "./config.ts";
import { exists } from "./paths.ts";
import { setUpElsewhere } from "./setting-up.ts";
import type { ToolId } from "./tool-read.ts";
import {
  hasLostVersion,
  hasVersion,
  miseGlobalConfig,
  miseName,
  normalizeTools,
  readSavedTools,
  TOOL_REGISTRY,
} from "./tools.ts";

interface List<Id extends string, Ids extends readonly Id[]> {
  readonly registry: Registry<Id>;
  readonly onceGiven: Ids;
  readonly normalize: (ids: Iterable<Id>) => Ids;
}

const AGENT_LIST = {
  registry: AGENT_REGISTRY,
  onceGiven: normalize(["claude", "codex"]),
  normalize,
} satisfies List<AgentId, ReturnType<typeof normalize>>;

const TOOL_LIST = {
  registry: TOOL_REGISTRY,
  onceGiven: normalizeTools(["go", "rust"]),
  normalize: normalizeTools,
} satisfies List<ToolId, ReturnType<typeof normalizeTools>>;

interface Places {
  readonly home: string;
  readonly data: string;
}

const upRanBefore = ({ home, data }: Places) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    if (yield* exists(machineFile(home))) {
      return true;
    }

    const real = (dir: string) =>
      fs.realPath(dir).pipe(Effect.orElseSucceed(() => dir));

    return (
      (yield* real(data)) !== (yield* real(home)) &&
      (yield* exists(pathsOf(data).t3Package))
    );
  });

const savedOrKept = <Id extends string, Ids extends readonly Id[], R>(
  list: List<Id, Ids>,
  saved: Option.Option<Ids>,
  places: Places,
  isHere: (id: Id, noted: boolean) => Effect.Effect<boolean, never, R>
) =>
  Effect.gen(function* () {
    if (Option.isSome(saved)) {
      return { ids: saved.value, from: "saved" } satisfies Had<Ids>;
    }

    const ran = yield* upRanBefore(places);
    const noted = yield* readInstalled(list.registry, places.data, []);

    const here = yield* Effect.filter(
      [...noted, ...(ran ? list.onceGiven : [])],
      (id) => isHere(id, noted.includes(id))
    );

    return {
      ids: list.normalize(here),
      from: ran || here.length > 0 ? "kept" : "default",
    } satisfies Had<Ids>;
  });

/**
 * The agents a machine chose before this run.
 *
 * A machine that named no agent once got Claude Code and Codex, and devbox did not save that. So
 * where `devbox up` ran before and no saved list can be read, the machine keeps what it has of the
 * two, and all that devbox noted as installed. That it ran shows in the home. Where a rebuild made
 * the home a new one, it shows in T3 Code under a `data` of its own, where only `devbox up` puts it.
 * The logs folder says nothing: the Upstash script and `devboxd` make it before the first run.
 *
 * npm moves an agent's command aside while it updates that agent, and `serve` updates them at its
 * start. So a noted agent counts without its command, and one of the two does while another process
 * sets the machine up. So does a command that leads nowhere, as moving `--data` by hand leaves one.
 * The run installs that agent again. The note of the other process is read before the disk, so one
 * that ends in between has put the command back by then.
 *
 * `there` is the agents of these that have a command, or may be about to: what a run that leaves one
 * out would take off.
 */
export const agentsHad = (home: string, data: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const toCome = Option.isSome(yield* setUpElsewhere(data));
    const saved = yield* readSavedAgents(data);
    const present = yield* presentAgents(data);
    const isThere = (id: AgentId) => toCome || present.get(id) === true;

    const had = yield* savedOrKept(
      AGENT_LIST,
      saved,
      { home, data },
      (id, noted) =>
        noted || isThere(id)
          ? Effect.succeed(true)
          : Effect.isSuccess(fs.readLink(agentBin(data, id)))
    );

    return { ...had, there: had.ids.filter(isThere) };
  });

/**
 * The tools a machine chose before this run, as `agentsHad` has the agents. The ones once given are
 * Go and Rust. A tool is there when mise's global config names it or `data` holds a version of it,
 * as a new home names none, and while another process still sets the machine up, since that one may
 * be about to install it. A version counts too that leads nowhere since `data` has another path. One
 * that devbox noted and that is not there was taken off by hand.
 */
export const toolsHad = (home: string, data: string) =>
  Effect.gen(function* () {
    const toCome = Option.isSome(yield* setUpElsewhere(data));
    const saved = yield* readSavedTools(data);
    const { own, theirs } = yield* miseGlobalConfig(home);

    return yield* savedOrKept(TOOL_LIST, saved, { home, data }, (id) =>
      Effect.gen(function* () {
        const isNamed = own.has(miseName(id)) || theirs.has(miseName(id));

        return (
          toCome ||
          isNamed ||
          (yield* hasVersion(data, id)) ||
          (yield* hasLostVersion(data, id))
        );
      })
    );
  });

/** The agents the next `devbox up` with no `--agents` and no terminal goes on with. `serve` uses this; it never asks. */
export const currentAgents = (home: string, data: string) =>
  Effect.map(agentsHad(home, data), ({ ids }) => ids);

/** The tools the next `devbox up` with no `--tools` goes on with. `serve` uses this; it never asks. */
export const currentTools = (home: string, data: string) =>
  Effect.map(toolsHad(home, data), ({ ids }) => ids);
