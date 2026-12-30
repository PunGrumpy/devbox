import { beforeAll, beforeEach, describe, expect, spyOn, test } from "bun:test";

import type { Answer } from "@devbox/machine/http.ts";
import {
  handOut,
  newChallenges,
  NO_WORKSPACE,
  verifyRequest,
  WORKSPACE_NOT_ALLOWED,
} from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { SKILLS_CHANGED } from "@devbox/machine/skills-list.ts";
import type { SkillRow, SkillsList } from "@devbox/machine/skills-list.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import { Down } from "@devbox/machine/wire.ts";
import { Effect, Option, Result, Schema } from "effect";

import { UNKNOWN_TO_AN_OLDER_SPOKE } from "../src/hub/act.ts";
import type { Caller } from "../src/hub/login.ts";
import {
  dropOtherSkills,
  newSkillsAsker,
  readSkills,
  skillListsIn,
  SKILLS_NOT_KEPT,
  skillsReply,
} from "../src/hub/skill-lists.ts";
import type { AskSkills } from "../src/hub/skill-lists.ts";
import { guestOf, SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { machineOver, workerOver } from "./support/devboxd.ts";
import {
  durableObject,
  eachMinute,
  pageCookie,
} from "./support/durable-object.ts";
import type { MachineEnd } from "./support/durable-object.ts";
import { SIGNER } from "./support/hubs.ts";
import { readJson } from "./support/json.ts";
import { memoryKv } from "./support/kv.ts";
import { databaseOver, memorySql } from "./support/record.ts";
import { framesOf, Read, skillHub } from "./support/skill-hub.ts";
import type { Kind } from "./support/skill-hub.ts";
import { answersWith, listNamed, summaryOf } from "./support/skill-lists.ts";

const MINUTE = 60_000;
const T0 = Date.parse("2026-11-30T12:00:30.000Z");
const PRIVATE = "zanzibar-harbour";
const PRIVATE_USE = "Moor the quillon ferry.";

const privateUse = (name: string) => (name === PRIVATE ? PRIVATE_USE : null);

type Answers = (fields: Fields) => Answer | null;

const refusing = (status: number, error: string) => () =>
  ({ status, body: JSON.stringify({ error }) }) satisfies Answer;

let cookie = "";

beforeAll(async () => {
  cookie = await pageCookie(durableObject().send);
});

const hubAt = () => skillHub(cookie, T0);

type Hub = ReturnType<typeof hubAt>;

interface Behaving {
  links: Answers;
  says: Answers;
}

const machineAt = (hub: Hub, end: MachineEnd, name: string) => {
  const does: Behaving = { links: () => null, says: () => null };
  const challenges = newChallenges();
  const asked: Fields[] = [];
  let read = 0;

  return {
    asked,
    end,
    does,
    answer: () => {
      const downs = end.heard
        .slice(read)
        .flatMap((frame) =>
          Option.toArray(Schema.decodeUnknownOption(Down)(frame))
        );

      read = end.heard.length;

      for (const down of downs) {
        const { id } = down;

        if (down.ask === "challenge") {
          end.say(
            JSON.stringify({ id, nonce: handOut(challenges, hub.now()) })
          );
          continue;
        }

        const verdict = verifyRequest(
          down,
          [SIGNER.key],
          { wall: hub.now(), steady: hub.now() },
          challenges
        );

        if (
          !verdict.ok ||
          !(verdict.do === "skills" || verdict.do === "link")
        ) {
          throw new Error("the hub asked for something else");
        }

        const answers = verdict.do === "link" ? does.links : does.says;
        asked.push(verdict.fields);
        const said = answers(verdict.fields);

        if (said === null) {
          end.close();
        } else {
          end.say(JSON.stringify({ id, ...said }));
        }
      }
    },
    report: (skills?: SkillsHere, kind: Kind = "devboxd") => {
      for (const frame of framesOf(name, hub.now(), skills, kind)) {
        end.say(frame);
      }
    },
  };
};

const TEAS = listNamed(["boil-tea", "pour-tea", "steep-tea", "whistle"]);
const MORE = listNamed(["boil-tea", "whistle"]);

const joined = async (hub: Hub, name = "edge-7") =>
  machineAt(hub, await hub.dial(await hub.join(name)), name);

describe("a machine that says which list it has", () => {
  const kinds = ["devbox alone", "devboxd"] as const;

  for (const kind of kinds) {
    test(`is asked for it, and it is there while the machine is off: ${kind}`, async () => {
      const hub = hubAt();
      const machine = await joined(hub);
      machine.does.says = answersWith(() => TEAS);
      machine.report(summaryOf(TEAS), kind);
      await hub.settledWith(machine);

      const { list, state } = await hub.read("edge-7");
      expect(state).toBe("current");
      expect(list).toEqual(TEAS);
      expect(machine.asked).toEqual([
        { from: "0" },
        { from: "2", list: TEAS.rev },
      ]);

      await hub.ring();
      machine.end.close();
      hub.at(60);
      await hub.ring();
      const off = await hub.read("edge-7");
      expect(off.list).toEqual(TEAS);
      expect(machine.asked).toHaveLength(2);
    });
  }

  test("lets the hub only read, with a devboxd from before this: its summary shows and its list does not", async () => {
    const hub = hubAt();
    const machine = await joined(hub);
    machine.does.says = refusing(403, WORKSPACE_NOT_ALLOWED);
    machine.report(summaryOf(TEAS));
    await hub.settledWith(machine);

    expect(await hub.read("edge-7")).toMatchObject({
      list: null,
      state: "not-allowed",
    });
    const shown = await hub.page("GET", "/api/machines");
    expect(await shown.text()).toContain(TEAS.rev);
  });

  for (const [what, says] of [
    ["400", refusing(400, UNKNOWN_TO_AN_OLDER_SPOKE)],
    ["409", refusing(409, NO_WORKSPACE)],
  ] as const) {
    test(`runs a devbox from before this, which answers ${what}: the hub says so`, async () => {
      const hub = hubAt();
      const machine = await joined(hub);
      machine.does.says = says;
      machine.report(summaryOf(TEAS));
      await hub.settledWith(machine);

      expect(await hub.read("edge-7")).toMatchObject({
        list: null,
        state: "old-devbox",
      });
    });
  }

  test("is not asked where it says nothing of its skills", async () => {
    const hub = hubAt();
    const machine = await joined(hub);
    machine.report();
    await hub.settledWith(machine);

    expect(machine.asked).toEqual([]);
    expect(await hub.read("edge-7")).toMatchObject({
      list: null,
      state: "untold",
    });
  });

  test("has 1,000 skills with names of 64 letters", async () => {
    const hub = hubAt();
    const machine = await joined(hub);

    const many = listNamed(
      Array.from({ length: 1000 }, (_, i) => `${i}-`.padEnd(64, "n"))
    );

    machine.does.says = answersWith(() => many, 60);
    machine.report(summaryOf(many));
    await hub.settledWith(machine);

    const { list } = await hub.read("edge-7");
    expect(list).toEqual(many);
  });

  test("gives the list the time it last said that this is its list", async () => {
    const hub = hubAt();
    const machine = await joined(hub);
    machine.does.says = answersWith(() => TEAS);
    machine.report(summaryOf(TEAS));
    await hub.settledWith(machine);

    const later = "2026-11-30T13:00:00.000Z";
    hub.at(60);
    machine.report(summaryOf(TEAS, later));
    await hub.settledWith(machine);

    const { list } = await hub.read("edge-7");
    expect(list).toEqual({ ...TEAS, readAt: later });
  });
});

const dayOf = async (listAt: (minute: number) => SkillsList) => {
  const hub = hubAt();
  const machine = await joined(hub);
  let minute = 0;
  machine.does.says = answersWith(() => listAt(minute), 1000);
  machine.report();
  await hub.settledWith(machine);

  return async (says: () => SkillsHere | null) => {
    const before = hub.rows();
    const asked = machine.asked.length;

    await eachMinute(24 * 60 - 1, async (now) => {
      minute = now;
      hub.at(now);
      machine.report(says() ?? undefined);
      await hub.settledWith(machine);
    });

    return {
      asked: machine.asked.length - asked,
      rows: hub.rows() - before,
    };
  };
};

const hourly = (minute: number) =>
  listNamed([`tea-${Math.floor(minute / 60)}`]);

describe("a day", () => {
  test("costs a machine whose skills never change one request and one write", async () => {
    const plain = await (await dayOf(() => TEAS))(() => null);
    const told = await (await dayOf(() => TEAS))(() => summaryOf(TEAS));

    expect(told.asked).toBe(1);
    expect(told.rows - plain.rows).toBe(1);
  });

  test("costs one whose skills change each hour 24 of each", async () => {
    let minute = -1;
    const plain = await (await dayOf(hourly))(() => null);

    const told = await (
      await dayOf(hourly)
    )(() => {
      minute += 1;

      return summaryOf(hourly(minute));
    });

    expect(told.asked).toBe(24);
    expect(told.rows - plain.rows).toBe(24);
  });

  test("asks one that never answers right 27 times", async () => {
    const costOf = await dayOf(() => TEAS);
    const other = listNamed(["whistle"]);

    const { asked } = await costOf(() => summaryOf(other));

    expect(asked).toBeLessThanOrEqual(27);
    expect(asked).toBeGreaterThan(20);
  });
});

const withList = async () => {
  const hub = hubAt();
  const machine = await joined(hub);
  machine.does.says = answersWith(() => TEAS);
  machine.report(summaryOf(TEAS));
  await hub.settledWith(machine);
  expect(hub.skillRows()).toEqual(["skills:edge-7"]);

  return { hub, machine };
};

describe("the list goes", () => {
  test("when somebody forgets the machine", async () => {
    const { hub } = await withList();
    await hub.page("DELETE", "/api/machines/edge-7");
    expect(hub.skillRows()).toEqual([]);
    expect(hub.stored()).not.toContain("boil-tea");
  });

  test("when a machine joins under its name", async () => {
    const { hub } = await withList();
    await hub.join("Edge-7");
    expect(hub.skillRows()).toEqual([]);
  });

  test("when the machine is forgotten while it tells its list", async () => {
    const { hub, machine } = await withList();
    const answer = answersWith(() => MORE);
    let isForgotten = Promise.resolve();

    machine.does.says = (fields) => {
      isForgotten = (async () => {
        await hub.page("DELETE", "/api/machines/edge-7");
      })();

      return answer(fields);
    };

    hub.at(2);
    machine.report(summaryOf(MORE));
    await hub.settledWith(machine);
    await isForgotten;
    await hub.settle();

    expect(hub.skillRows()).toEqual([]);
  });

  test("and what an older socket still tells is not kept once another has its place", async () => {
    const hub = hubAt();
    const token = await hub.join("edge-7");
    const older = machineAt(hub, await hub.dial(token), "edge-7");
    older.report(summaryOf(TEAS));
    const newer = machineAt(hub, await hub.dial(token), "edge-7");
    newer.does.says = answersWith(() => MORE);
    older.does.says = answersWith(() => TEAS);
    await hub.settledWith(older, newer);
    hub.at(2);
    newer.report(summaryOf(MORE));
    await hub.settledWith(older, newer);

    const { list } = await hub.read("edge-7");
    expect(list).toEqual(MORE);
  });
});

test("a machine whose socket drops at each request costs the others nothing", async () => {
  const hub = hubAt();
  const broken = await joined(hub, "edge-8");
  const machine = await joined(hub);
  machine.does.says = answersWith(() => TEAS);
  broken.report();
  machine.report();
  await hub.ring();
  broken.report(summaryOf(MORE));
  machine.report(summaryOf(TEAS));
  await hub.settledWith(broken, machine);

  const { list, others, state } = await hub.read("edge-7");
  expect({ list, state }).toEqual({ list: TEAS, state: "current" });
  expect(others).toEqual([{ list: null, machine: "edge-8", state: "untold" }]);
});

test("the name of a skill and what it is for are in the list and in nothing else the hub says, keeps in its record or logs", async () => {
  const spies = (["debug", "error", "info", "log", "warn"] as const).map(
    (name) => spyOn(console, name)
  );

  try {
    const hub = hubAt();
    const machine = await joined(hub);
    let list = listNamed([PRIVATE, "whistle"], privateUse);
    machine.does.says = answersWith(() => list);
    machine.report(summaryOf(list));
    await hub.settledWith(machine);
    expect(hub.value("skills:edge-7")).toContain(PRIVATE);
    expect(hub.value("skills:edge-7")).toContain(PRIVATE_USE);

    const others = await Promise.all(
      ["/api/machines", "/api/record", "/api/month", "/api/projects"].map(
        async (at) => {
          const answered = await hub.page("GET", at);

          return await answered.text();
        }
      )
    );

    list = listNamed([PRIVATE, "whistle", "boil-tea"], privateUse);
    hub.at(2);
    machine.report(summaryOf(list));
    hub.breaking.puts(1);
    await hub.settledWith(machine);

    machine.does.says = () => ({
      status: 200,
      body: `{"${PRIVATE}":"${PRIVATE_USE}`,
    });
    hub.at(4);
    machine.report(summaryOf(list));
    await hub.settledWith(machine);
    const refused = await hub.page("POST", "/api/machines/edge-7/skills");

    const said = spies.flatMap(({ mock }) =>
      mock.calls.flatMap((args: readonly unknown[]) => args.map(String))
    );

    expect(said).toContain(SKILLS_NOT_KEPT);

    for (const text of [
      ...said,
      ...others,
      ...hub.uncaught,
      ...machine.end.heard,
      await refused.text(),
    ]) {
      expect(text).not.toContain(PRIVATE);
      expect(text).not.toContain(PRIVATE_USE);
    }
  } finally {
    for (const spy of spies) {
      spy.mockRestore();
    }
  }
});

test("what a skill is for is in the list of its own machine, and not in the short part of the others", async () => {
  const hub = hubAt();
  const machine = await joined(hub);
  const second = await joined(hub, "edge-8");
  const list = listNamed([PRIVATE, "whistle"], privateUse);
  machine.does.says = answersWith(() => list);
  machine.report(summaryOf(list));
  second.report();
  await hub.settledWith(machine, second);

  const own = await hub.read("edge-7");
  expect(own.list).toEqual(list);

  const other = await hub.page("GET", "/api/machines/edge-8/skills");
  const text = await other.text();
  expect(text).toContain(PRIVATE);
  expect(text).not.toContain(PRIVATE_USE);
  const { others } = await hub.read("edge-8");
  expect(others[0]?.list?.skills).toEqual(
    list.skills.map(({ hashes, name, source }) => ({ hashes, name, source }))
  );
});

const holding = async () => {
  const kv = memoryKv();
  const list = listNamed([PRIVATE], privateUse);

  await Effect.runPromise(
    newSkillsAsker(
      kv,
      () => T0
    )({
      name: "edge-7",
      rev: list.rev,
      ask: (fields) =>
        Effect.succeed(Option.some(answersWith(() => list)(fields))),
      isKept: () => true,
    })
  );

  return kv.get("skills:edge-7") ?? "";
};

describe("who may read the list", () => {
  const callers = {
    viewer: [{ ...SIGNED_IN, role: "viewer" }, 200],
    member: [{ ...SIGNED_IN, role: "member" }, 200],
    owner: [{ ...SIGNED_IN, role: "owner" }, 200],
    guest: [guestOf({ id: "7", login: "made-up-guest" }), 401],
    "one signed out": [SIGNED_OUT, 401],
  } as const satisfies Record<string, readonly [Caller, number]>;

  for (const [who, [caller, status]] of Object.entries(callers)) {
    for (const [what, hubOver] of [
      ["devbox hub", machineOver],
      ["the hub on Cloudflare", workerOver],
    ] as const) {
      test(`${who} gets ${status} from ${what}, as for the machine's page`, async () => {
        const kv = memoryKv();
        const hub = hubOver({ kv });
        kv.put("skills:edge-7", await holding());
        const url = "/api/machines/edge-7/skills";
        const page = await hub.ask("GET", "/api/machines", { caller });
        const list = await hub.ask("GET", url, { caller });

        expect([page.status, list.status]).toEqual([status, status]);
        expect(JSON.stringify(list).includes(PRIVATE_USE)).toBe(status === 200);
        expect(JSON.stringify(page)).not.toContain(PRIVATE_USE);
        expect(hub.asked).toEqual([]);
      });
    }
  }

  test("nobody writes it, and no machine by another name has one", async () => {
    const hub = hubAt();
    await joined(hub);
    const post = await hub.page("POST", "/api/machines/edge-7/skills");
    const none = await hub.page("GET", "/api/machines/edge-9/skills");
    const odd = await hub.page("GET", "/api/machines/%E0%A4%A/skills");

    expect([post.status, none.status, odd.status]).toEqual([405, 404, 404]);
  });
});

const row = (name: string, over: Partial<SkillRow> = {}) =>
  ({
    name,
    hashes: [],
    source: null,
    seenBy: [],
    broken: null,
    description: null,
    isCut: false,
    ...over,
  }) satisfies SkillRow;

const readFrom = async (says: Answers) =>
  await Effect.runPromise(
    readSkills((fields) => Effect.succeed(Option.fromNullishOr(says(fields))))
  );

describe("what a machine answers", () => {
  const { skills: _skills, ...head } = TEAS;

  let told = 0;

  beforeEach(() => {
    told = 0;
  });

  const paged =
    (...pages: readonly object[]) =>
    () => {
      const page = pages[told] ?? {};
      told += 1;

      return {
        status: 200,
        body: JSON.stringify({ ...head, next: null, ...page }),
      };
    };

  const wrong = {
    "no JSON": () => ({ status: 200, body: "{" }),
    "a page of another shape": paged({ skills: "boil-tea" }),
    "one page twice": paged(
      { skills: [row("a")], next: 1 },
      { skills: [row("a")], next: 2 }
    ),
    "a skill out of its place": paged({ skills: [row("b"), row("a")] }),
    "an account that is not there": paged({
      skills: [row("a", { seenBy: [1] })],
    }),
    "a next page that is not next": paged({ skills: [row("a")], next: 7 }),
    "pages with nothing in them": paged({ skills: [], next: 0 }),
    "a second page of another list": paged(
      { skills: [row("a")], next: 1 },
      { skills: [row("b")], rev: "ba9876543210" }
    ),
    "another count of what is left out": paged(
      { skills: [row("a")], next: 1 },
      { skills: [row("b")], left: 4 }
    ),
    "a name of 300 letters": paged({ skills: [row("a".repeat(300))] }),
    "a description of 1,001 letters": paged({
      skills: [row("a", { description: "a".repeat(1001) })],
    }),
    "more than a row on Cloudflare holds": paged({
      skills: Array.from({ length: 1000 }, (_, i) =>
        row(String(10_000 + i), { description: "ก".repeat(1000) })
      ),
    }),
    "more than 1,000": paged({
      skills: Array.from({ length: 1001 }, (_, i) => row(String(10_000 + i))),
    }),
  };

  for (const [what, says] of Object.entries(wrong)) {
    test(`is no list with ${what}`, async () => {
      expect(await readFrom(says)).toEqual(Result.fail("unreadable"));
    });
  }

  test("is asked again from the start when the skills changed between two pages", async () => {
    let list = TEAS;
    let count = 0;
    const answer = answersWith(() => list);

    const read = await readFrom((fields) => {
      const said = answer(fields);
      count += 1;
      list = MORE;

      return said;
    });

    expect(read).toEqual(Result.succeed(MORE));
    expect(count).toBe(3);
  });

  test("is given up when they change each time", async () => {
    let count = 0;

    const read = await readFrom((fields) => {
      count += 1;

      return answersWith(() => listNamed(["a", "b", "c", `made-up-${count}`]))(
        fields
      );
    });

    expect(read).toEqual(Result.fail("changing"));
    expect(count).toBe(6);
  });

  test("may hold a field and a kind of broken this hub does not know", async () => {
    const read = await readFrom(
      paged({ skills: [{ ...row("a"), broken: "too-new", about: PRIVATE }] })
    );

    expect(read).toEqual(
      Result.succeed({ ...head, skills: [row("a", { broken: "too-new" })] })
    );
  });
});

const silent = () => Effect.succeed(Option.none<Answer>());

const asking = () => {
  const kv = memoryKv();
  let clock = T0;
  const ask = newSkillsAsker(kv, () => clock);

  const read = () => {
    const { body } = skillsReply(
      { method: "GET", pathname: "/api/machines/edge-7/skills" },
      kv,
      [{ name: "edge-7", spoke: "trusted", skills: summaryOf(TEAS) }]
    );

    return readJson(Read, body);
  };

  const once = async (
    says: AskSkills<never>,
    rev: string | null = TEAS.rev
  ) => {
    await Effect.runPromise(
      ask({ rev, name: "edge-7", ask: says, isKept: () => true })
    );
  };

  return {
    kv,
    once,
    read,
    at: (ms: number) => {
      clock = T0 + ms;
    },
  };
};

describe("the hub that asks", () => {
  test("waits 1, 5, 15 and then 60 minutes after a try that gave nothing", async () => {
    const { at, once, read } = asking();
    const asked: number[] = [];

    await eachMinute(200, async (minute) => {
      at(minute * MINUTE);
      await once(() => {
        asked.push(minute);

        return silent();
      });
    });

    expect(asked).toEqual([0, 1, 6, 21, 81, 141]);
    expect(read()).toMatchObject({ list: null, state: "no-answer" });
  });

  test("asks at once when its clock went back", async () => {
    const { at, once, read } = asking();
    await once(silent);
    at(-60 * MINUTE);
    await once((fields) =>
      Effect.succeed(Option.some(answersWith(() => TEAS)(fields)))
    );

    expect(read().state).toBe("current");
  });

  test("keeps the list it had when a later try gives nothing", async () => {
    const { at, once, read } = asking();
    await once(
      (fields) => Effect.succeed(Option.some(answersWith(() => MORE)(fields))),
      MORE.rev
    );
    at(2 * MINUTE);
    await once(silent);

    const { list, state } = read();
    expect(state).toBe("no-answer");
    expect(list).toEqual(MORE);
  });

  test("asks a machine once at a time", async () => {
    const { once } = asking();
    let count = 0;

    const slow: AskSkills<never> = (fields) =>
      Effect.promise(async () => {
        count += 1;
        await Bun.sleep(5);

        return Option.some(answersWith(() => TEAS, 9)(fields));
      });

    await Promise.all([once(slow), once(slow), once(slow)]);
    expect(count).toBe(1);
  });
});

const later = (list: SkillsList) => ({
  ...list,
  readAt: "2026-11-30T12:00:20.000Z",
});

const says = (list: SkillsList) => (fields: Fields) =>
  Effect.succeed(Option.some(answersWith(() => list)(fields)));

const linked = (skills: number) => () =>
  ({
    status: 200,
    body: JSON.stringify({
      skills,
      act: "link",
      accounts: skills === 0 ? [] : [{ at: 0, count: skills }],
      left: {},
    }),
  }) satisfies Answer;

describe("the list after a press that linked skills", () => {
  const press = JSON.stringify({
    act: "link",
    list: TEAS.rev,
    skills: "all",
    accounts: "all",
  });

  const pressed = async (links: Answers) => {
    const hub = hubAt();
    const machine = await joined(hub);
    machine.does.says = answersWith(() => TEAS);
    machine.report(summaryOf(TEAS));
    await hub.settledWith(machine);

    machine.does.says = answersWith(() => later(MORE));
    machine.does.links = links;
    machine.asked.length = 0;

    const answering = setInterval(machine.answer, 1);

    try {
      const reply = await hub.page("POST", "/api/machines/edge-7/link", press);

      return {
        machine,
        asked: machine.asked.length,
        read: await hub.read("edge-7"),
        status: reply.status,
      };
    } finally {
      clearInterval(answering);
    }
  };

  test("is there when the page reads it, before the machine's next minute", async () => {
    const { read, status } = await pressed(linked(2));

    expect(status).toBe(200);
    expect(read).toMatchObject({ list: later(MORE), state: "current" });
  });

  test("is there too when it was another list than the person saw", async () => {
    const { read, status } = await pressed(refusing(409, SKILLS_CHANGED));

    expect(status).toBe(412);
    expect(read).toMatchObject({ list: later(MORE), state: "current" });
  });

  test("is not asked for when nothing changed", async () => {
    const { asked, read } = await pressed(linked(0));

    expect(asked).toBe(1);
    expect(read).toMatchObject({ list: TEAS, state: "current" });
  });

  test("is asked for whatever is kept and however soon, and a try that gives none leaves what was there", async () => {
    const { once, read } = asking();
    await once(says(TEAS));
    await once(says(later(MORE)), null);
    expect(read()).toMatchObject({ list: later(MORE), state: "current" });

    await once(silent, null);
    expect(read()).toMatchObject({ list: later(MORE), state: "current" });
  });

  test("is not put back by an ask that began before the press", async () => {
    const { once, read } = asking();
    const old = Promise.withResolvers<Option.Option<Answer>>();
    const slow = once(() => Effect.promise(async () => await old.promise));
    await once(says(later(MORE)), null);
    old.resolve(Option.some(answersWith(() => TEAS, 9)({})));
    await slow;

    expect(read()).toMatchObject({ list: later(MORE), state: "current" });
  });

  test("is not taken for the machine's when it was read before the machine last said what it has", async () => {
    const { once, read } = asking();
    await once(says({ ...MORE, readAt: "2026-11-30T11:59:00.000Z" }), null);

    expect(read().state).toBe("asking");
  });
});

test("devbox hub keeps the lists in its SQLite, and drops those of machines it no longer has", () => {
  const kv = skillListsIn(databaseOver(memorySql()));
  kv.put("skills:edge-7", "one");
  kv.put("skills:edge-7", "two");
  kv.put("skills:edge-8", "three");
  expect(kv.get("skills:edge-7")).toBe("two");
  expect(kv.get("skills:edge-9")).toBeUndefined();

  dropOtherSkills(kv, ["Edge-8"]);
  expect(kv.list("skills:")).toEqual([["skills:edge-8", "three"]]);
});
