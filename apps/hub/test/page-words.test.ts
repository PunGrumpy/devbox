import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describeActionReply, HUB_ACTIONS } from "@/lib/actions";
import { ROOT_OPS, withheldSentence } from "@/lib/host";
import { ROLES } from "@/lib/roles";
import { NOT_ANSWERING, notListed } from "@/lib/wait";

const HUB = path.join(import.meta.dir, "..");

const STATUSES = [
  null,
  200,
  202,
  204,
  400,
  401,
  403,
  404,
  409,
  413,
  500,
  502,
  503,
  504,
] as const;

const isAction = (name: string): name is keyof typeof HUB_ACTIONS =>
  Object.hasOwn(HUB_ACTIONS, name);

const OF_ACTIONS = Object.keys(HUB_ACTIONS)
  .filter(isAction)
  .flatMap((action) =>
    STATUSES.map(
      (status) => describeActionReply(action, "edge-7", status).message
    )
  );

const WITHHELD = [
  ...(["no-daemon", "offline", "silent", "untrusted"] as const).map((why) =>
    withheldSentence("edge-7", { why })
  ),
  ...[ROOT_OPS, ...ROOT_OPS.map((op) => [op])].flatMap((ops) => [
    withheldSentence("edge-7", { ops, why: "not-allowed" }),
    ...ROLES.map((role) =>
      withheldSentence("edge-7", { ops, role, why: "role" })
    ),
  ]),
];

const COMMENT = /^ *(?:\/\*|\*|\/\/).*$/gmu;

const QUOTED = /"(?<text>(?:[^"\\\n]|\\.)*)"/gu;

const TEMPLATE = /`(?<text>(?:[^`\\]|\\.)*)`/gu;

const BETWEEN_TAGS = /(?<=[^=]>)(?<text>[^<>{}"`;]+)(?=[<{])/gu;

const isSentence = (text: string) =>
  /^(?:[A-Z]|\$\{).* /u.test(text) && /[.!?]$/u.test(text);

const IN_THE_SOURCE = [
  ...new Bun.Glob("{lib,components}/*.{ts,tsx}").scanSync(HUB),
]
  .flatMap((file) => {
    const source = readFileSync(path.join(HUB, file), "utf-8").replaceAll(
      COMMENT,
      ""
    );

    return [QUOTED, TEMPLATE, BETWEEN_TAGS].flatMap((kind) => [
      ...source.matchAll(kind),
    ]);
  })
  .flatMap(({ groups }) => {
    const text = (groups?.text ?? "").replaceAll(/\s+/gu, " ").trim();

    return isSentence(text) ? [text] : [];
  });

const SAID = [...new Set([...OF_ACTIONS, ...WITHHELD, ...IN_THE_SOURCE])];

const those = (wrong: RegExp) => SAID.filter((text) => wrong.test(text));

describe("what the page says", () => {
  test("is read here, from every answer to an act and from the source", () => {
    expect(OF_ACTIONS.length).toBeGreaterThan(150);
    expect(IN_THE_SOURCE.length).toBeGreaterThan(400);
    expect(IN_THE_SOURCE).toContain(NOT_ANSWERING);
  });

  test("has no word of how the hub and a machine talk", () => {
    expect(
      those(/\b(?:spokes?|(?:web)?sockets?|frames?|challenges?|nonces?)\b/iu)
    ).toEqual([]);
  });

  test("says what an op does where a machine or a role withholds it, and not its raw name", () => {
    const hyphened = ROOT_OPS.filter((op) => op.includes("-")).join("|");

    const raw = new RegExp(
      `(?<![\\w-])(?:${hyphened})(?![\\w-])|\\ballow (?:${ROOT_OPS.join("|")})\\b`,
      "u"
    );

    expect(WITHHELD.filter((text) => raw.test(text))).toEqual([]);
    expect(IN_THE_SOURCE.filter((text) => raw.test(text))).toEqual([]);
  });

  test("gives no script to run where a whole command belongs", () => {
    expect(those(/\b(?:run|runs|with) \w+\.sh\b/iu)).toEqual([]);
  });

  test("tells what goes on and what to do when the hub is gone, or no longer knows a machine", () => {
    expect(NOT_ANSWERING).toBe(
      "The hub is not answering. What runs on your machines goes on without it. Try again."
    );
    expect(notListed("edge-7")).toBe(
      "The hub no longer lists edge-7. It was removed, or has not reported since the hub started."
    );
    expect(withheldSentence("edge-7", { why: "silent" })).toBe(
      "edge-7 has not told this hub whether it trusts the hub's key, so the hub asks it for nothing yet. What runs on edge-7 goes on, and this clears within a minute of its daemon answering."
    );
  });

  test("tells how to update a hub on a machine and one on Cloudflare", () => {
    for (const action of ["connect", "disconnect"] as const) {
      const { message } = describeActionReply(action, "", 404);

      expect(message).toContain("devbox update");
      expect(message).toContain("deploy it again");
    }
  });
});
