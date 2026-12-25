import type { Report } from "@devbox/machine/fleet.ts";
import {
  fingerprint,
  NOT_TRUSTED,
  publicKeyOf,
} from "@devbox/machine/signed.ts";
import { Schema } from "effect";

import { CODE_MS } from "../../src/hub/enroll.ts";
import {
  durableObject,
  ORIGIN,
  pageCookie,
  spokeAt,
} from "../support/durable-object.ts";
import type { MachineEnd } from "../support/durable-object.ts";
import { readJson } from "../support/json.ts";
import { keyFrom } from "./keys.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const HUB = keyFrom(1);
const HUB_KEY = publicKeyOf(HUB);
const SECRETS = { HUB_KEY: HUB.export({ format: "pem", type: "pkcs8" }) };

const START = Date.parse("2026-12-02T10:00:30.000Z");
const MINUTE_MS = 60_000;
const STALE_MS = 150_000;
const HANGS_MS = 4000;

const NAMES = ["edge-7", "Edge-7", "edge-8"] as const;
const BOXES = [0, 1, 2] as const;

const WAITS = [
  1000,
  MINUTE_MS,
  STALE_MS,
  STALE_MS + 1,
  CODE_MS - 1,
  CODE_MS,
] as const;

const NO_VALUE = "__proto__";

const ODD = [
  { name: "edge-8" },
  { hubMs: 1e308 },
  { units: [{ unit: NO_VALUE, active: "failed", restarts: -1e308 }] },
  { backup: { last: "failed", at: "not a time", workedAt: "nor this" } },
  { backup: { last: "ok", at: "+275760-09-13T00:00:00.001Z" } },
  { devbox: { version: "", commit: NO_VALUE } },
  {
    t3: {
      environmentId: NO_VALUE,
      label: "",
      version: "",
      url: "x:",
      latencyMs: -1,
    },
  },
  {
    rex: {
      version: "",
      startedAt: "not a time",
      address: null,
      dnsName: null,
      sessions: [
        {
          id: NO_VALUE,
          label: NO_VALUE,
          programs: [
            { name: NO_VALUE, block: NO_VALUE, app: null, status: "blocked" },
          ],
        },
      ],
    },
  },
  {
    runs: [
      {
        id: "../x",
        what: NO_VALUE,
        startedAt: "not a time",
        endedAt: "",
        status: NO_VALUE,
        tail: ["\u{1F600}".repeat(200)],
      },
    ],
  },
  { workspace: { user: "", heardAt: "not a time", missing: "" } },
] as const;

const JUNK = [
  { frame: "", code: 1007 },
  { frame: "null", code: 1007 },
  { frame: "{}", code: 1007 },
  { frame: `"${"x".repeat(13_000)}"`, code: 1009 },
  { frame: new ArrayBuffer(8), code: 1003 },
  { frame: '{"kind":"host"}', code: null },
  { frame: `{"kind":"host","host":"${"x".repeat(300_000)}"}`, code: null },
  { frame: '{"kind":"workspace","workspace":7}', code: null },
  { frame: '{"id":"made-up","nonce":"made-up"}', code: null },
  { frame: '{"id":"made-up","status":202,"body":"{}"}', code: null },
] as const;

type Odd = (typeof ODD)[number] | Partial<Pick<Report, "platform">>;

type Action = "leave" | "update";

type Box = (typeof BOXES)[number];

type Name = (typeof NAMES)[number];

type Step =
  | { readonly do: "code"; readonly name: Name }
  | {
      readonly do: "take";
      readonly box: Box;
      readonly back: number;
      readonly replaces: boolean;
      readonly twice: boolean;
      readonly lost: boolean;
    }
  | { readonly do: "dial"; readonly box: Box }
  | {
      readonly do: "report";
      readonly back: number;
      readonly odd: number | null;
    }
  | { readonly do: "host"; readonly back: number }
  | { readonly do: "wide"; readonly back: number }
  | { readonly do: "junk"; readonly back: number; readonly junk: number }
  | { readonly do: "close"; readonly back: number }
  | { readonly do: "forge"; readonly back: number }
  | { readonly do: "press"; readonly name: Name; readonly action: Action }
  | { readonly do: "answer" }
  | { readonly do: "forget"; readonly name: Name }
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "wake" }
  | { readonly do: "restart" };

const KINDS = [
  "code",
  "take",
  "take",
  "dial",
  "dial",
  "report",
  "report",
  "report",
  "host",
  "host",
  "wide",
  "junk",
  "close",
  "forge",
  "forge",
  "press",
  "answer",
  "answer",
  "forget",
  "wait",
  "wait",
  "wake",
  "restart",
] as const satisfies readonly Step["do"][];

const backOf = (random: Random) => (random.chance(0.6) ? 0 : random.int(4));

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  code: (random) => ({ do: "code", name: random.pick(NAMES) }),
  take: (random) => ({
    do: "take",
    box: random.pick(BOXES),
    back: backOf(random),
    replaces: random.chance(0.4),
    twice: random.chance(0.2),
    lost: random.chance(0.1),
  }),
  dial: (random) => ({ do: "dial", box: random.pick(BOXES) }),
  report: (random) => ({
    do: "report",
    back: backOf(random),
    odd: random.chance(0.3) ? random.int(ODD.length) : null,
  }),
  host: (random) => ({ do: "host", back: backOf(random) }),
  wide: (random) => ({ do: "wide", back: backOf(random) }),
  junk: (random) => ({
    do: "junk",
    back: backOf(random),
    junk: random.int(JUNK.length),
  }),
  close: (random) => ({ do: "close", back: backOf(random) }),
  forge: (random) => ({ do: "forge", back: backOf(random) }),
  press: (random) => ({
    do: "press",
    name: random.pick(NAMES),
    action: random.pick(["update", "update", "leave"]),
  }),
  answer: () => ({ do: "answer" }),
  forget: (random) => ({ do: "forget", name: random.pick(NAMES) }),
  wait: (random) => ({ do: "wait", ms: random.pick(WAITS) }),
  wake: () => ({ do: "wake" }),
  restart: () => ({ do: "restart" }),
};

const joins = (random: Random) => {
  const box = random.pick(BOXES);

  return [
    STEPS.code(random),
    {
      box,
      do: "take",
      back: 0,
      replaces: random.chance(0.4),
      twice: false,
      lost: false,
    },
    { do: "dial", box },
    { do: "report", back: 0, odd: null },
  ] as const satisfies readonly Step[];
};

const swaps = (random: Random) => {
  const [code, take, dial, report] = joins(random);

  return [
    code,
    take,
    { do: "host", back: 0 },
    dial,
    report,
  ] as const satisfies readonly Step[];
};

const asks = (random: Random) =>
  [
    STEPS.press(random),
    STEPS[random.pick(KINDS)](random),
    { do: "answer" },
    STEPS[random.pick(KINDS)](random),
    { do: "answer" },
  ] satisfies readonly Step[];

const some = (random: Random) => {
  if (random.chance(0.2)) {
    return random.chance(0.5) ? joins(random) : swaps(random);
  }

  return random.chance(0.15)
    ? asks(random)
    : [STEPS[random.pick(KINDS)](random)];
};

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ name: Schema.String, token: Schema.String });

const Page = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      state: Schema.String,
      vitals: Schema.NullOr(Schema.Struct({ load: Schema.Number })),
      host: Schema.optional(
        Schema.Struct({
          processes: Schema.Array(Schema.Struct({ pid: Schema.Number })),
        })
      ),
    })
  ),
  history: Schema.Struct({
    states: Schema.Record(Schema.String, Schema.String),
  }),
});

interface Machine {
  token: string | null;
  trusts: boolean;
}

interface Seat {
  readonly key: string;
  token: string | null;
  name: string;
  dialed: boolean;
  link: Link | null;
  host: number | null;
  sampled: boolean;
}

interface Link {
  readonly end: MachineEnd;
  readonly spoke: ReturnType<typeof spokeAt>;
  readonly machine: Machine;
  readonly seat: Seat;
  readonly name: string;
  latest: {
    readonly load: number;
    readonly at: number;
    readonly trusts: boolean;
  } | null;
}

interface MadeCode {
  readonly text: string;
  readonly name: string;
  readonly expiresAt: number;
  live: boolean;
}

interface Press {
  readonly action: Action;
  readonly link: Link;
  readonly status: () => number | null;
  did: boolean;
  untrusted: boolean;
}

const isGood = (status: number) => status >= 200 && status < 300;

const turn = async () => {
  const { promise, resolve } = Promise.withResolvers<null>();
  setImmediate(resolve, null);

  return await promise;
};

const until: (is: () => boolean, giveUpAt: number) => Promise<boolean> = async (
  is,
  giveUpAt
) => {
  if (is()) {
    return true;
  }

  if (performance.now() > giveUpAt) {
    return false;
  }

  await turn();

  return await until(is, giveUpAt);
};

let signedIn: Promise<string> | undefined;

const cookieOf = async () => {
  signedIn ??= pageCookie(durableObject().send);

  return await signedIn;
};

const playing = (cookie: string) => {
  let now = START;
  const hub = durableObject(SECRETS, () => now);

  const machines: readonly Machine[] = BOXES.map(() => ({
    token: null,
    trusts: false,
  }));

  const seats = new Map<string, Seat>();
  const codes: MadeCode[] = [];
  const links: Link[] = [];
  const secrets: string[] = [];
  let press: Press | null = null;
  let answered: number | null = null;
  let count = 0;
  let broke: string | null = null;

  const wrong = (is: boolean, why: string) => {
    if (is) {
      broke ??= why;
    }
  };

  const seatOf = (name: string) => {
    const key = name.toLowerCase();

    const seat = seats.get(key) ?? {
      key,
      name,
      token: null,
      dialed: false,
      link: null,
      host: null,
      sampled: false,
    };

    seats.set(key, seat);

    return seat;
  };

  const holds = (link: Link) => link.seat.link === link;

  const ends = (link: Link) => {
    if (holds(link)) {
      link.seat.link = null;
    }
  };

  const liveOf = ({ link }: Seat) =>
    link !== null && link.latest !== null && now - link.latest.at <= STALE_MS
      ? link.latest
      : null;

  const forgets = (seat: Seat) => {
    wrong(
      seat.link !== null && seat.link.end.closing()?.code !== 1000,
      "left the socket of a machine it forgot open"
    );
    seat.token = null;
    seat.link = null;
    seat.host = null;
    seat.sampled = false;

    for (const code of codes) {
      code.live &&= code.name.toLowerCase() !== seat.key;
    }
  };

  const page = async (method: string, pathname: string, body = "") =>
    await hub.send(method, pathname, { cookie, origin: ORIGIN }, body);

  const atOnce = async <A>(what: string, asked: () => Promise<A>) => {
    const before = hub.writes();
    const got = await asked();
    wrong(
      press === null && hub.writes() - before > 1,
      `a crash can keep half of what ${what} writes`
    );

    return got;
  };

  const machineOf = (box: Box) =>
    machines[box] ?? { token: null, trusts: false };

  const linkAt = (back: number) => links.at(-1 - back);

  const shown = async () => {
    const r = await page("GET", "/api/machines");
    const text = await r.text();
    wrong(r.status !== 200, "the page cannot read the machines");
    wrong(
      secrets.some((secret) => text.includes(secret)),
      "the page was sent a code or a token"
    );

    return readJson(Page, text);
  };

  const look = async () => {
    const { machines: rows, history } = await shown();
    const stored = hub.stored();
    wrong(
      secrets.some((secret) => stored.includes(secret)),
      "kept a code or a token as it is"
    );
    wrong(hub.uncaught.length > 0, "a frame made the hub throw");

    const known = new Set<string>();

    for (const seat of seats.values()) {
      const live = liveOf(seat);

      const [row, second] = rows.filter(
        ({ name }) => name.toLowerCase() === seat.key
      );

      wrong(second !== undefined, "shows one machine twice");

      if (live === null && !seat.sampled) {
        wrong(row !== undefined, "shows a machine it was never told of");
      } else {
        known.add(seat.key);
        wrong(row === undefined, "a machine is missing from the page");
      }

      if (row !== undefined) {
        wrong(
          (live !== null) !== (row.state !== "offline"),
          "shows a machine online that is not, or offline that is"
        );
        wrong(
          live !== null && row.name !== seat.link?.name,
          "shows a machine under a name it did not join as"
        );
        wrong(
          (live?.load ?? null) !== (row.vitals?.load ?? null),
          "shows a reading that is not the machine's latest"
        );
        wrong(
          seat.host !== (row.host?.processes[0]?.pid ?? null),
          "shows an inventory that is not the machine's latest"
        );
      }
    }

    wrong(
      rows.some(({ name }) => !known.has(name.toLowerCase())),
      "shows a machine that never joined"
    );
    wrong(
      Object.keys(history.states).some(
        (name) => seats.get(name.toLowerCase())?.sampled !== true
      ),
      "keeps the history of a machine it forgot"
    );
  };

  const settled = async () => {
    if (press === null) {
      return;
    }

    const { action, link, status, did, untrusted } = press;

    if (!holds(link)) {
      const ended = await until(
        () => status() !== null,
        performance.now() + HANGS_MS
      );

      wrong(!ended, "a request goes on after the machine's socket ended");
    }

    const got = status();

    if (got === null) {
      return;
    }

    press = null;
    answered = got;
    wrong(did && !isGood(got), "said a request failed that the machine did");
    wrong(
      !did && isGood(got) && !(action === "leave" && untrusted),
      "said a request worked that the machine did not do"
    );

    if (action === "leave" && isGood(got)) {
      forgets(link.seat);
    }
  };

  const code = async (name: Name) => {
    const r = await atOnce(
      "making a code",
      async () => await page("POST", "/api/enroll", JSON.stringify({ name }))
    );

    wrong(r.status !== 201, "made no code");
    const { code: text } = readJson(Code, await r.text());
    secrets.push(text);
    codes.push({ text, name, expiresAt: now + CODE_MS, live: true });
  };

  const take = async (step: Extract<Step, { readonly do: "take" }>) => {
    const made = codes.at(-1 - step.back);

    if (made === undefined) {
      return;
    }

    const machine = machineOf(step.box);
    const replaces = step.replaces ? machine.token : null;
    const may = made.live && now < made.expiresAt;

    const body = JSON.stringify(
      replaces === null ? { code: made.text } : { code: made.text, replaces }
    );

    const taken = await atOnce(
      "taking a code",
      async () =>
        await Promise.all(
          Array.from(
            { length: step.twice ? 2 : 1 },
            async () => await hub.send("POST", "/api/enroll/take", {}, body)
          )
        )
    );

    const [good, another] = taken.filter(({ status }) => status === 200);
    made.live = false;
    wrong(another !== undefined, "took one code twice");
    wrong(good === undefined && may, "refused a good code");
    wrong(good !== undefined && !may, "took a code that is spent or expired");

    if (good === undefined) {
      return;
    }

    const { token } = readJson(Token, await good.text());
    const seat = seatOf(made.name);

    const left =
      replaces === null
        ? undefined
        : [...seats.values()].find((each) => each.token === replaces);

    secrets.push(token);
    seat.token = token;
    seat.name = made.name;
    seat.dialed = false;
    seat.host = null;

    if (left !== undefined && left !== seat) {
      forgets(left);
    }

    if (!step.lost) {
      machine.token = token;
      machine.trusts = true;
    }
  };

  const dial = async (box: Box) => {
    const machine = machineOf(box);

    const { status, end } = await atOnce(
      "a dial",
      async () => await hub.dial(machine.token ?? "made-up")
    );

    const seat = [...seats.values()].find(
      ({ token }) => token !== null && token === machine.token
    );

    wrong(end === null && seat !== undefined, "refused a machine's own token");
    wrong(end !== null && seat === undefined, "took a token that was stopped");
    wrong(end === null && status !== 401, "refused a dial with another status");

    if (end === null || seat === undefined) {
      return;
    }

    if (!seat.dialed) {
      seat.dialed = true;
      seat.host = null;
    }

    wrong(
      seat.link !== null && seat.link.end.closing()?.code !== 4000,
      "left two sockets open under one name"
    );

    const link: Link = {
      end,
      machine,
      seat,
      name: seat.name,
      spoke: spokeAt(
        end,
        () => (machine.trusts ? [HUB_KEY] : []),
        () => now
      ),
      latest: null,
    };

    seat.link = link;
    links.push(link);
  };

  const says = (
    back: number,
    frame: string | ArrayBuffer,
    then: (link: Link, code: number | null) => void
  ) => {
    const link = linkAt(back);

    if (link === undefined) {
      return;
    }

    const held = holds(link);
    link.end.say(frame);

    if (held) {
      const closed = link.end.closing()?.code ?? null;
      then(link, closed);

      if (closed !== null) {
        ends(link);
      }
    }
  };

  const reportOf = (machine: Machine | undefined, load: number, more: Odd) =>
    JSON.stringify({
      name: "edge-7",
      kind: "computer",
      trusts: machine?.trusts === true ? [fingerprint(HUB_KEY)] : [],
      vitals: {
        load,
        memory: { used: 1, total: 2 },
        disk: { used: 1, total: 2 },
      },
      t3: null,
      platform: "linux",
      links: [],
      tailnet: null,
      ...more,
    });

  const report = ({ back, odd }: Extract<Step, { readonly do: "report" }>) => {
    count += 1;
    const load = count / 1000;
    const machine = linkAt(back)?.machine;
    const more = odd === null ? {} : (ODD[odd] ?? {});

    says(back, reportOf(machine, load, more), (link, closed) => {
      wrong(
        odd === null && closed !== null,
        "closed the socket of a good report"
      );
      link.latest = { load, at: now, trusts: link.machine.trusts };
    });
  };

  const host = (back: number) => {
    count += 1;
    const pid = count;

    const frame = JSON.stringify({
      kind: "host",
      host: {
        root: true,
        disks: [],
        swap: null,
        processes: [{ pid, user: "", name: "", cpu: 0, memory: 0 }],
        services: [],
        ports: [],
        updates: null,
      },
    });

    says(back, frame, (link, closed) => {
      wrong(closed !== null, "closed the socket of a good inventory");
      link.seat.host = pid;
    });
  };

  const asked = (but: readonly Link[] = []) =>
    links.filter((link) => link.spoke.unread() && !but.includes(link));

  const wide = (back: number) => {
    const frame = reportOf(undefined, 0, {
      platform: `\u2714${"x".repeat(9000)}`,
    });

    says(back, frame, (_, closed) => {
      wrong(closed !== 1009, "kept a report too big for its socket");
    });
  };

  const closes = (back: number) => {
    const link = linkAt(back);

    if (link !== undefined) {
      link.end.close();
      ends(link);
    }
  };

  const pressed = async (name: Name, action: Action) => {
    if (press !== null) {
      return;
    }

    const seat = seatOf(name);
    const { machines: rows } = await shown();
    const row = rows.find((each) => each.name.toLowerCase() === seat.key);
    const before = asked();
    let status: number | null = null;

    void page("POST", `/api/machines/${row?.name ?? name}/${action}`).then(
      (r) => {
        ({ status } = r);

        return null;
      }
    );

    const { link } = seat;

    const heard = await until(
      () => status !== null || asked(before).length > 0,
      performance.now() + HANGS_MS
    );

    wrong(!heard, "a request neither reached a machine nor got an answer");
    wrong(
      asked(before).some((each) => each !== link),
      "asked a machine for something meant for another"
    );

    if (link === null || liveOf(seat)?.trusts !== true) {
      wrong(
        status !== (row === undefined ? 404 : 409),
        "asked a machine that cannot be asked"
      );

      return;
    }

    wrong(status !== null, "refused a request for a machine that is online");

    press = {
      action,
      link,
      status: () => status,
      did: false,
      untrusted: false,
    };
  };

  const answers = async () => {
    if (press === null || !holds(press.link)) {
      return;
    }

    const { action, link, status } = press;

    for (const { status: said, body } of link.spoke.answer()) {
      press.did ||= said === 202;
      press.untrusted ||= body.includes(NOT_TRUSTED);

      if (action === "leave" && said === 202) {
        link.machine.token = null;
        link.machine.trusts = false;
      }
    }

    const went = await until(
      () => status() !== null || link.spoke.unread(),
      performance.now() + HANGS_MS
    );

    wrong(!went, "a request goes on after the machine answered");
  };

  const forge = (back: number) => {
    const link = linkAt(back);

    const frame = press?.link.end.heard.findLast((text) =>
      text.includes('"ask"')
    );

    if (link === undefined || frame === undefined || link === press?.link) {
      return;
    }

    const { id } = readJson(Schema.Struct({ id: Schema.String }), frame);
    link.end.say(JSON.stringify({ id, nonce: "made-up" }));
    link.end.say(
      JSON.stringify({
        id,
        status: 202,
        body: JSON.stringify({ asked: true, run: null }),
      })
    );
  };

  const ring = async () => {
    await hub.ring().catch(() => {
      wrong(true, "a sample failed");
    });

    for (const seat of seats.values()) {
      seat.sampled ||= liveOf(seat) !== null;
    }

    const next = hub.alarmAt() ?? 0;
    wrong(
      next <= now || next > now + MINUTE_MS,
      "the next sample is not due within a minute"
    );
  };

  const waits: (to: number) => Promise<void> = async (to) => {
    const due = hub.alarmAt() ?? to + 1;

    if (due > to || broke !== null) {
      now = to;

      return;
    }

    now = Math.max(now, due);
    await ring();
    await waits(to);
  };

  const act = async (step: Step) => {
    switch (step.do) {
      case "code": {
        await code(step.name);
        break;
      }

      case "take": {
        await take(step);
        break;
      }

      case "dial": {
        await dial(step.box);
        break;
      }

      case "report": {
        report(step);
        break;
      }

      case "host": {
        host(step.back);
        break;
      }

      case "wide": {
        wide(step.back);
        break;
      }

      case "junk": {
        const junk = JUNK[step.junk] ?? JUNK[0];
        says(step.back, junk.frame, (_, closed) => {
          wrong(closed !== junk.code, "took junk for something else");
        });
        break;
      }

      case "close": {
        closes(step.back);
        break;
      }

      case "forge": {
        forge(step.back);
        break;
      }

      case "press": {
        await pressed(step.name, step.action);
        break;
      }

      case "answer": {
        await answers();
        break;
      }

      case "forget": {
        const r = await atOnce(
          "removing a machine",
          async () => await page("DELETE", `/api/machines/${step.name}`)
        );

        wrong(r.status !== 204, "did not remove a machine");
        forgets(seatOf(step.name));
        break;
      }

      case "wait": {
        await waits(now + step.ms);
        break;
      }

      case "wake": {
        if (press === null) {
          hub.wake();
        }

        break;
      }

      case "restart": {
        hub.restart();

        for (const seat of seats.values()) {
          seat.link = null;
        }

        break;
      }

      default: {
        return step satisfies never;
      }
    }

    await settled();
    await look();

    return broke;
  };

  return { act, answered: () => answered };
};

const WAY_OUT: readonly Step[] = [
  { do: "answer" },
  { do: "answer" },
  { do: "code", name: "edge-7" },
  {
    do: "take",
    box: 0,
    back: 0,
    replaces: false,
    twice: false,
    lost: false,
  },
  { do: "dial", box: 0 },
  { do: "report", back: 0, odd: null },
  { do: "press", name: "edge-7", action: "update" },
  { do: "answer" },
  { do: "answer" },
];

/**
 * A code joins one machine once, within ten minutes. A name has one machine, and what the page shows
 * of it and what the hub asks of it are that machine's alone, whatever sockets the hub closed still
 * send, whatever another machine sends, and whenever the hub starts again. A machine that is removed
 * leaves nothing, and a new code always brings one back.
 */
export const worker: Search<Step> = {
  steps: (random) => [
    ...joins(random),
    ...Array.from({ length: 4 + random.int(20) }, () => some(random)).flat(),
  ],

  broken: async (steps) => {
    const { act, answered } = playing(await cookieOf());

    return (
      (await firstBroken([...steps, ...WAY_OUT], act)) ??
      (answered() === 202 ? null : "a new code did not bring a machine back")
    );
  },
};
