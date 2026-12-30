import { rmSync } from "node:fs";
import path from "node:path";

import {
  handOut,
  newChallenges,
  verifyRequest,
} from "@devbox/machine/signed.ts";
import type { Challenges } from "@devbox/machine/signed.ts";
import type { SkillsList } from "@devbox/machine/skills-list.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import { Down } from "@devbox/machine/wire.ts";
import { Option, Schema } from "effect";

import { newSkillsReader } from "../../src/machine/skills-here.ts";
import {
  durableObject,
  eachMinute,
  pageCookie,
} from "../support/durable-object.ts";
import type { MachineEnd } from "../support/durable-object.ts";
import { write } from "../support/files.ts";
import { makeMachine } from "../support/host.ts";
import { SIGNER } from "../support/hubs.ts";
import { runWith } from "../support/run.ts";
import { linkTo, sharedSkills, writeSkill } from "../support/skill-homes.ts";
import { framesOf, skillHub } from "../support/skill-hub.ts";
import { skillsFrom } from "../support/skill-lists.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const NAME = "edge-7";
const T0 = Date.parse("2026-11-30T12:00:30.000Z");

const TEXTS = ["Boil water.", "Boil milk."] as const;

type Has = (typeof TEXTS)[number] | "no-head" | "no-file" | "gone" | null;

const HAS = [...TEXTS, "no-head", "no-file", "gone", null] as const;

const HOW = ["well", "well", "well", "twice", "lost", "wrong"] as const;

type Step =
  | { readonly do: "change"; readonly skill: number; readonly to: Has }
  | { readonly do: "report"; readonly times: number }
  | { readonly do: "look" }
  | { readonly do: "say" }
  | {
      readonly do: "answer";
      readonly how: (typeof HOW)[number];
      readonly newest: boolean;
    }
  | { readonly do: "wait"; readonly minutes: number }
  | { readonly do: "hub sleeps" }
  | { readonly do: "machine restarts" }
  | { readonly do: "forget" };

const SKILLS = 36;

const nameOf = (skill: number) => `${skill}-`.padEnd(240, "n");

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  change: (random) => ({
    do: "change",
    skill: random.pick([0, 9, 20, 33, SKILLS, SKILLS + 1]),
    to: random.pick(HAS),
  }),
  report: (random) => ({ do: "report", times: random.pick([1, 1, 2]) }),
  look: () => ({ do: "look" }),
  say: () => ({ do: "say" }),
  answer: (random) => ({
    do: "answer",
    how: random.pick(HOW),
    newest: random.pick([false, false, true]),
  }),
  wait: (random) => ({ do: "wait", minutes: random.pick([1, 2, 7, 70]) }),
  "hub sleeps": () => ({ do: "hub sleeps" }),
  "machine restarts": () => ({ do: "machine restarts" }),
  forget: () => ({ do: "forget" }),
};

const DOES = [
  "change",
  "change",
  "report",
  "report",
  "report",
  "look",
  "say",
  "answer",
  "answer",
  "answer",
  "answer",
  "answer",
  "answer",
  "answer",
  "answer",
  "wait",
  "wait",
  "hub sleeps",
  "machine restarts",
  "forget",
] as const satisfies readonly Step["do"][];

const signingIn = pageCookie(durableObject().send);

const isText = Schema.is(Schema.Literals(TEXTS));

const listedFrom = (has: ReadonlyMap<string, Has>) =>
  JSON.stringify(
    [...has]
      .flatMap(([name, is]) =>
        is === null
          ? []
          : [[name, ...(isText(is) ? [null, is] : [is, null])] as const]
      )
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
  );

const listedIn = (list: SkillsList) =>
  JSON.stringify(
    list.skills.map(({ broken, description, name }) => [
      name,
      broken,
      description,
    ])
  );

const breath = async () => {
  await Bun.sleep(0);
  await Bun.sleep(0);
  await Bun.sleep(0);
};

interface Line {
  end: MachineEnd | null;
}

const play = async (steps: readonly Step[]) => {
  const m = makeMachine();
  const dir = sharedSkills(m);
  const hub = skillHub(await signingIn, T0);
  const has = new Map<string, Has>();
  const listedAs = new Map<string, string>();
  const unanswered: Down[] = [];
  let challenges: Challenges = newChallenges();
  const witness = newSkillsReader();
  let reader = newSkillsReader();
  let { answer } = skillsFrom(m);
  const line: Line = { end: null };
  let token = "";
  let read = 0;
  let minute = 0;
  let looked: SkillsHere | null = null;
  let toldRev: string | null = null;

  const put = (name: string, to: Has) => {
    const at = path.join(dir, name);
    rmSync(at, { force: true, recursive: true });
    has.set(name, to);

    if (isText(to)) {
      writeSkill(dir, name, to);
    } else if (to === "gone") {
      linkTo(at, path.join(m.base, "nowhere"));
    } else if (to !== null) {
      write(path.join(at, to === "no-head" ? "SKILL.md" : "notes.md"), "Tea.");
    }
  };

  const dial = async () => {
    line.end?.close();
    line.end = await hub.dial(token);
    read = 0;
    unanswered.length = 0;
    challenges = newChallenges();
  };

  const look = async () => {
    const { value } = await runWith(m, reader.now(m.home));
    looked = value;
  };

  const note = async () => {
    const { value } = await runWith(m, witness.now(m.home));
    listedAs.set(value.rev, listedFrom(has));
  };

  const say = () => {
    toldRev = looked?.rev ?? null;

    for (const frame of framesOf(NAME, hub.now(), looked ?? undefined)) {
      line.end?.say(frame);
    }
  };

  const hear = () => {
    const heard = line.end?.heard ?? [];

    unanswered.push(
      ...heard
        .slice(read)
        .flatMap((frame) =>
          Option.toArray(Schema.decodeUnknownOption(Down)(frame))
        )
    );
    read = heard.length;
  };

  const answerOne = async (how: (typeof HOW)[number], isNewest: boolean) => {
    const down = isNewest ? unanswered.pop() : unanswered.shift();

    if (down === undefined || how === "lost") {
      return;
    }

    const { id } = down;

    if (down.ask === "challenge") {
      const frame = { id, nonce: handOut(challenges, hub.now()) };
      line.end?.say(JSON.stringify(frame));

      return;
    }

    const verdict = verifyRequest(
      down,
      [SIGNER.key],
      { wall: hub.now(), steady: hub.now() },
      challenges
    );

    if (!verdict.ok) {
      line.end?.say(
        JSON.stringify({ id, status: 403, body: '{"error":"made up"}' })
      );

      return;
    }

    ({ challenges } = verdict);
    const said = await answer(verdict.fields);

    const frame = JSON.stringify({
      id,
      ...said,
      body: how === "wrong" ? said.body.slice(0, -9) : said.body,
    });

    line.end?.say(frame);

    if (how === "twice") {
      line.end?.say(frame);
    }
  };

  const wait = (minutes: number) => {
    minute += minutes;
    hub.at(minute);
  };

  const does = async (step: Step) => {
    if (step.do === "change") {
      put(nameOf(step.skill), step.to);
      await note();
    } else if (step.do === "report") {
      await look();

      for (let time = 0; time < step.times; time += 1) {
        say();
      }
    } else if (step.do === "look") {
      await look();
    } else if (step.do === "say") {
      say();
    } else if (step.do === "answer") {
      await answerOne(step.how, step.newest);
    } else if (step.do === "wait") {
      wait(step.minutes);
    } else if (step.do === "hub sleeps") {
      hub.wake();
    } else if (step.do === "machine restarts") {
      reader = newSkillsReader();
      ({ answer } = skillsFrom(m));
      await dial();
    } else {
      await hub.page("DELETE", `/api/machines/${NAME}`);

      if (hub.skillRows().length > 0) {
        return "a list outlives its machine";
      }

      token = await hub.join(NAME);
      await dial();
    }

    return null;
  };

  const wrongNow = async () => {
    if (hub.uncaught.length > 0) {
      return "the hub threw";
    }

    const answered = await hub.page("GET", `/api/machines/${NAME}/skills`);

    if (answered.status !== 200) {
      return null;
    }

    const { list, state } = await hub.read(NAME);

    if (list === null) {
      return state === "current" ? "no list is said to be current" : null;
    }

    const listed = listedIn(list);

    if (state === "current" && list.rev !== toldRev) {
      return "a list is said to be current that the machine did not say";
    }

    return listedAs.get(list.rev) === listed
      ? null
      : "a list is not the one of its rev";
  };

  const answerAll: (left?: number) => Promise<void> = async (left = 3) => {
    hear();

    if (unanswered.length === 0 && left === 0) {
      return;
    }

    const next = unanswered.length > 0 ? 3 : left - 1;
    await answerOne("well", false);
    await breath();
    await answerAll(next);
  };

  const settled = async () => {
    await dial();
    wait(90);

    await eachMinute(2, async () => {
      await look();
      say();
      await breath();
      await answerAll();
      wait(2);
    });

    const { list, state } = await hub.read(NAME);

    if (state !== "current" || list === null) {
      return `in the end the hub has no list: ${state}`;
    }

    return listedIn(list) === listedFrom(has)
      ? await wrongNow()
      : "in the end the hub has another list than the machine";
  };

  try {
    for (let skill = 0; skill < SKILLS; skill += 1) {
      put(nameOf(skill), TEXTS[0]);
    }

    await note();
    token = await hub.join(NAME);
    await dial();

    const broken = await firstBroken(steps, async (step) => {
      const why = await does(step);
      await breath();
      hear();

      return why ?? (await wrongNow());
    });

    return broken ?? (await settled());
  } finally {
    line.end?.close();
    rmSync(m.base, { force: true, recursive: true });
  }
};

/**
 * A machine whose skills change while it tells the hub which it has, with answers that are lost, wrong,
 * late or come twice, a hub that loses its memory, and a machine that restarts or joins again. The hub
 * never says a list is current that is not the one the machine last spoke of, and once both are left
 * alone it holds exactly what is in the folder.
 */
export const skillLists: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 12 + random.int(24) }, () =>
      STEPS[random.pick(DOES)](random)
    ),
  broken: play,
};
