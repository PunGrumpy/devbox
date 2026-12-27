import { poll } from "../support/run.ts";
import { bareT3, dial, proxyTo, quietT3, soon } from "../support/sockets.ts";
import type { End } from "../support/sockets.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const PUBLIC = "https://edge-7.example.com";
const INNER = "10.0.0.1:3773";

type Step =
  | {
      readonly do: "ask";
      readonly how: How;
      readonly edge: boolean;
      readonly after: number | null;
    }
  | { readonly do: "send"; readonly ask: number }
  | {
      readonly do: "answer";
      readonly ask: number;
      readonly how: Answer;
    }
  | {
      readonly do: "leave";
      readonly ask: number;
      readonly reset: boolean;
      readonly answered: boolean;
    }
  | { readonly do: "die" }
  | { readonly do: "back" };

const KINDS = [
  "ask",
  "ask",
  "ask",
  "send",
  "send",
  "answer",
  "answer",
  "answer",
  "answer",
  "answer",
  "leave",
  "die",
  "back",
] as const satisfies readonly Step["do"][];

const ANSWERS = [
  "head",
  "head",
  "part",
  "part",
  "end",
  "refuse",
  "cut",
  "reset",
] as const;

type Answer = (typeof ANSWERS)[number];

const stepOf: (random: Random) => Step = (random) => {
  const kind = random.pick(KINDS);
  const ask = random.int(4);

  switch (kind) {
    case "ask": {
      return {
        do: kind,
        how: random.pick(["get", "upload", "socket"]),
        edge: random.chance(0.7),
        after: random.chance(0.3) ? ask : null,
      };
    }

    case "answer": {
      return { ask, do: kind, how: random.pick(ANSWERS) };
    }

    case "leave": {
      return {
        ask,
        do: kind,
        reset: random.chance(0.5),
        answered: random.chance(0.4),
      };
    }

    case "send": {
      return { ask, do: kind };
    }

    case "die": {
      return { do: kind };
    }

    case "back": {
      return { do: kind };
    }

    default: {
      return kind satisfies never;
    }
  }
};

type Stage =
  | "asked"
  | "answering"
  | "joined"
  | "answered"
  | "refused"
  | "lost"
  | "cut"
  | "left";

const UNFINISHED = new Set<Stage>(["asked", "answering", "joined"]);

type How = "get" | "upload" | "socket";

interface Ask {
  readonly path: string;
  readonly how: How;
  readonly edge: boolean;
  readonly client: End;
  readonly from: number;
  readonly said: string[];
  readonly told: string[];
  to?: number;
  side?: End;
  stage: Stage;
  answeredLate: boolean;
}

const NEXT = /(?:GET|POST) \/r\d+ HTTP/u;
const PARTS = 4;
const PART = "part";

const requestOf = (path: string, how: How, edge: boolean) =>
  [
    `${how === "upload" ? "POST" : "GET"} ${path} HTTP/1.1`,
    `host: ${INNER}`,
    ...(edge ? ["x-forwarded-proto: http"] : []),
    ...(how === "upload" ? [`content-length: ${PARTS * PART.length}`] : []),
    ...(how === "socket" ? ["connection: Upgrade", "upgrade: websocket"] : []),
    "",
    how === "upload" ? PART : "",
  ].join("\r\n");

const chunk = (text: string) => `${text.length.toString(16)}\r\n${text}\r\n`;

const HEAD = "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n";
const REFUSAL = "HTTP/1.1 401 Unauthorized\r\ncontent-length: 4\r\n\r\npart";

const SWITCH =
  "HTTP/1.1 101 Switching Protocols\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n";

const afterHead = (text: string) => {
  const end = text.indexOf("\r\n\r\n");

  return end === -1 ? "" : text.slice(end + 4);
};

const chunked = (told: readonly string[], whole: boolean) =>
  `${told.map(chunk).join("")}${whole ? chunk("") : ""}`;

const STATUS = {
  asked: null,
  answering: 200,
  joined: 101,
  answered: 200,
  refused: 401,
  lost: 502,
  cut: null,
  left: null,
} as const satisfies Record<Stage, number | null>;

const clientSees = (ask: Ask) => {
  const { client, stage, how, told, from, to } = ask;
  const text = client.text().slice(from, to);
  const status = STATUS[stage];

  if (stage === "left") {
    return null;
  }

  if (stage === "asked" && text !== "") {
    return "a client got an answer nobody gave";
  }

  if (status !== null && !text.startsWith(`HTTP/1.1 ${status} `)) {
    return `a client whose request is ${stage} never saw ${status}`;
  }

  if (stage === "lost" || stage === "asked") {
    return null;
  }

  const body =
    how === "socket" ? told.join("") : chunked(told, stage === "answered");

  return afterHead(text) === body
    ? null
    : `what a client read is not what T3 Code wrote, ${stage}`;
};

const endsWrong = ({ how, stage, client, side, answeredLate }: Ask) => {
  const over =
    stage === "cut" ||
    stage === "refused" ||
    (how === "socket" && stage === "lost");

  if (over && !client.over()) {
    return `a connection stays open when its request is ${stage}`;
  }

  return stage === "left" && !answeredLate && side?.over() !== true
    ? "T3 Code keeps a request whose client left"
    : null;
};

const t3Sees = (ask: Ask, everyRequest: string) => {
  const { path, how, edge, said, side, stage } = ask;

  if (stage === "lost") {
    return null;
  }

  if (side === undefined) {
    return "T3 Code never got a request";
  }

  const line = ` ${path} HTTP/1.1\r\n`;

  if (everyRequest.split(line).length !== 2) {
    return "T3 Code got a request twice";
  }

  const text = side.text().split(line)[1]?.split(NEXT)[0] ?? "";
  const host = edge ? new URL(PUBLIC).host : INNER;

  if (!text.includes(`host: ${host}\r\n`)) {
    return "T3 Code got a request with the wrong Host";
  }

  if (text.includes("x-forwarded-proto: https\r\n") !== edge) {
    return "T3 Code got a request with the wrong scheme";
  }

  return how === "get" || afterHead(text) === said.join("")
    ? null
    : "what T3 Code read is not what a client wrote";
};

const cut = ({ socket }: End, how: "cut" | "reset") => {
  if (how === "reset") {
    socket.resetAndDestroy();
  } else {
    socket.destroy();
  }
};

const say = (ask: Ask) => {
  const sending =
    ask.how === "upload"
      ? ask.said.length < PARTS && UNFINISHED.has(ask.stage)
      : ask.stage === "joined";

  if (sending) {
    ask.said.push(PART);
    ask.client.socket.write(PART);
  }
};

const answerFirst = (ask: Ask, side: End, how: Answer) => {
  const joins = ask.how === "socket";

  if (how === "head") {
    side.socket.write(joins ? SWITCH : HEAD);
    ask.stage = joins ? "joined" : "answering";
  } else if (how === "refuse" && joins) {
    side.socket.write(REFUSAL);
    ask.told.push(PART);
    ask.stage = "refused";
  } else if (how === "cut" || how === "reset") {
    cut(side, how);
    ask.stage = "lost";
  }
};

const answerOn = (ask: Ask, side: End, how: Answer) => {
  const joined = ask.stage === "joined";

  if (how === "part") {
    side.socket.write(joined ? PART : chunk(PART));
    ask.told.push(PART);
  } else if (how === "end" && joined) {
    side.socket.end();
    ask.stage = "cut";
  } else if (how === "end") {
    side.socket.write(chunk(""));
    ask.stage = "answered";
  } else if (how === "cut" || how === "reset") {
    cut(side, how);
    ask.stage = "cut";
  }
};

const answer = (ask: Ask, how: Answer) => {
  if (ask.side === undefined || !UNFINISHED.has(ask.stage)) {
    return;
  }

  if (ask.stage === "asked") {
    answerFirst(ask, ask.side, how);
  } else {
    answerOn(ask, ask.side, how);
  }
};

const leave = (ask: Ask, reset: boolean, answered: boolean) => {
  if (ask.to !== undefined) {
    return;
  }

  if (UNFINISHED.has(ask.stage)) {
    if (answered) {
      answer(ask, "head");
      answer(ask, "end");
      ask.answeredLate = true;
    }

    ask.stage = "left";
  }

  cut(ask.client, reset ? "reset" : "cut");
};

const onAsked = (
  ask: Ask,
  step: Extract<Step, { do: "send" | "answer" | "leave" }>
) => {
  if (step.do === "send") {
    say(ask);
  } else if (step.do === "answer") {
    answer(ask, step.how);
  } else {
    leave(ask, step.reset, step.answered);
  }
};

const isFree = ({ stage, to, how, said, client }: Ask) =>
  [
    stage === "answered",
    to === undefined,
    how !== "upload" || said.length === PARTS,
    !client.over(),
    !client.socket.destroyed,
  ].every(Boolean);

const play = async (steps: readonly Step[]) => {
  const asks: Ask[] = [];
  const first = await quietT3();
  const lives = [first];
  const { port } = first;
  const behind = await proxyTo(port, PUBLIC);
  let up = true;
  let crashes = 0;

  const crashed = () => {
    crashes += 1;
  };

  process.on("uncaughtException", crashed);

  const problem = () => {
    if (crashes > 0) {
      return "devbox serve ended with an error nobody caught";
    }

    const everyRequest = lives
      .flatMap(({ ends }) => ends.map((end) => end.text()))
      .join("\n");

    for (const ask of asks) {
      ask.side ??= lives
        .flatMap(({ ends }) => ends)
        .find((end) => end.text().includes(` ${ask.path} HTTP/1.1\r\n`));

      const why =
        clientSees(ask) ?? endsWrong(ask) ?? t3Sees(ask, everyRequest);

      if (why !== null) {
        return why;
      }
    }

    return null;
  };

  const settled = async () => {
    await poll(() => (problem() === null ? true : undefined), 1000, 1);

    return problem();
  };

  const ask = ({ how, edge, after }: Extract<Step, { do: "ask" }>) => {
    const before = after === null ? undefined : asks[after];
    const again = before !== undefined && isFree(before) ? before : undefined;
    const client = again?.client ?? dial(behind.port, "");
    const from = client.text().length;
    const path = `/r${asks.length}`;

    if (again !== undefined) {
      again.to = from;
    }

    client.socket.write(requestOf(path, how, edge));
    asks.push({
      path,
      how,
      edge,
      client,
      from,
      said: how === "upload" ? [PART] : [],
      told: [],
      stage: up ? "asked" : "lost",
      answeredLate: false,
    });
  };

  const die = () => {
    lives.at(-1)?.die();
    up = false;

    for (const each of asks) {
      if (each.stage === "asked") {
        each.stage = "lost";
      } else if (UNFINISHED.has(each.stage)) {
        each.stage = "cut";
      }
    }
  };

  const doStep = async (step: Step) => {
    if (step.do === "ask") {
      ask(step);
    } else if (step.do === "die") {
      die();
    } else if (step.do === "back") {
      if (!up) {
        lives.push(await bareT3(port));
        up = true;
      }
    } else {
      const asked = asks[step.ask];

      if (asked !== undefined) {
        onAsked(asked, step);
      }
    }

    return await settled();
  };

  const stopped = async () => {
    const stopping = behind.stop().then(() => null);

    return (
      (await Promise.race([
        stopping,
        Bun.sleep(1000).then(() => "the proxy waits for a client to leave"),
      ])) ??
      ((await soon(() => asks.every(({ client }) => client.over())))
        ? null
        : "the proxy stopped and left a connection open")
    );
  };

  try {
    return (await firstBroken(steps, doStep)) ?? (await stopped());
  } finally {
    for (const { client } of asks) {
      client.socket.destroy();
    }

    for (const life of lives) {
      life.die();
    }

    await behind.stop();
    process.off("uncaughtException", crashed);
  }
};

/**
 * Clients that ask, send, read and leave through the real proxy, in front of a T3 Code that answers
 * each a piece at a time, refuses, breaks off, dies and comes back. A request reaches T3 Code once,
 * whole, with the public host when it came through an edge. Its client reads what T3 Code wrote as
 * T3 Code writes it, a whole answer only when T3 Code gave one, and 502 when it gave none. When one
 * side goes, the other is told. The proxy stops without waiting for a client.
 */
export const proxy: Search<Step> = {
  steps: (random) => Array.from({ length: 16 }, () => stepOf(random)),
  broken: play,
};
