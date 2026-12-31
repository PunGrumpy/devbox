import { SkillsList } from "@devbox/machine/skills-list.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import { Schema } from "effect";

import type { HubEnv } from "../../src/hub/worker.ts";
import { durableObject, ORIGIN } from "./durable-object.ts";
import { reporting, SIGNER } from "./hubs.ts";
import { readJson } from "./json.ts";

const MINUTE = 60_000;

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const Listing = Schema.Struct({
  machine: Schema.String,
  state: Schema.String,
  list: Schema.NullOr(SkillsList),
});

const Short = Schema.Struct({
  name: Schema.String,
  hashes: Schema.Array(Schema.String),
  source: Schema.NullOr(Schema.String),
  description: Schema.optionalKey(Schema.Unknown),
  isCut: Schema.optionalKey(Schema.Unknown),
});

/** What the page reads of the skills of a machine. */
export const Read = Schema.Struct({
  ...Listing.fields,
  others: Schema.Array(
    Schema.Struct({
      ...Listing.fields,
      list: Schema.NullOr(Schema.Struct({ skills: Schema.Array(Short) })),
    })
  ),
});

const HUB_KEY = SIGNER.privateKey.export({ format: "pem", type: "pkcs8" });

/**
 * The hub in a Durable Object at `at`, whose page is open with `cookie`. `read` gives what the page reads of
 * a machine's skills, and `settledWith` has machines answer until the hub waits for nothing.
 */
export const skillHub = (cookie: string, at: number, secrets: HubEnv = {}) => {
  let clock = at;
  const hub = durableObject({ HUB_KEY, ...secrets }, () => clock);

  const page = async (method: string, pathname: string, body = "") =>
    await hub.send(method, pathname, { cookie, origin: ORIGIN }, body);

  const read = async (name: string) => {
    const answered = await page("GET", `/api/machines/${name}/skills`);

    return readJson(Read, await answered.text());
  };

  const join = async (name: string) => {
    const made = await page("POST", "/api/enroll", JSON.stringify({ name }));
    const { code } = readJson(Code, await made.text());

    const taken = await hub.send(
      "POST",
      "/api/enroll/take",
      {},
      JSON.stringify({ code })
    );

    return readJson(Token, await taken.text()).token;
  };

  const dial = async (token: string) => {
    const { end } = await hub.dial(token);

    if (end === null) {
      throw new Error("the hub took no socket");
    }

    return end;
  };

  const settledWith = async (
    ...machines: readonly { answer: () => void }[]
  ) => {
    const answering = setInterval(() => {
      for (const { answer } of machines) {
        answer();
      }
    }, 0);

    try {
      await hub.settle();
    } finally {
      clearInterval(answering);
    }
  };

  return {
    ...hub,
    dial,
    join,
    page,
    read,
    settledWith,
    now: () => clock,
    at: (minute: number) => {
      clock = at + minute * MINUTE;
    },
    skillRows: () => hub.keys().filter((key) => key.startsWith("skills:")),
  };
};

/** A machine whose `devbox spoke` reports to the hub, or one with a devboxd that carries its workspace. */
export type Kind = "devbox alone" | "devboxd";

/** What a machine named `name` sends the hub each minute, when it says `skills` of what it has. */
export const framesOf = (
  name: string,
  now: number,
  skills: SkillsHere | undefined,
  kind: Kind = "devboxd"
) => {
  const { report } = reporting(now, name).latest;
  const said = { ...report, tailnet: null };

  return kind === "devbox alone"
    ? [JSON.stringify({ ...said, skills })]
    : [
        JSON.stringify({
          ...said,
          workspace: {
            user: "dev",
            heardAt: new Date(now).toISOString(),
            missing: null,
          },
        }),
        JSON.stringify({ kind: "workspace", workspace: { skills } }),
      ];
};
