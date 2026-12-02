import { describe, expect, test } from "bun:test";

import { INSTALL_URL, templateOf } from "@/lib/recipe";
import { runOf, sheetReducer, startSheet } from "@/lib/sheet";
import type { Sheet, SheetEvent } from "@/lib/sheet";

const KEY = "-pub-key-123";

const MINTED = {
  code: "made-up-code",
  expiresAt: "2026-12-02T10:10:00.000Z",
  name: "edge-7",
  url: "https://hub.example.com",
};

const after = (...events: SheetEvent[]) => {
  let sheet = startSheet("edge-7");

  for (const event of events) {
    sheet = sheetReducer(sheet, event);
  }

  return sheet;
};

const commandOf = (sheet: Sheet, enroll = false) => {
  const run = runOf(sheet, KEY, enroll);

  return run.kind === "ready" ? run.command : run.kind;
};

describe("the sheet", () => {
  test("starts on the machine, with the Agents server template", () => {
    expect(startSheet("edge-7")).toMatchObject({
      agents: ["claude", "codex"],
      apps: ["herdr", "agent-browser"],
      name: "edge-7",
      tools: ["node", "python", "uv"],
      where: "paste",
    });
    expect(templateOf(startSheet("edge-7"))?.id).toBe("agents-server");
  });

  test("a template sets agents, apps and tools at once, and a chip after it makes the choice Custom", () => {
    const web = after({ id: "web", type: "template" });

    expect(web).toMatchObject({
      agents: ["claude", "codex"],
      apps: ["agent-browser"],
      tools: ["node"],
    });
    expect(templateOf(web)?.id).toBe("web");

    const edited = sheetReducer(web, {
      tick: { id: "go", kind: "tools" },
      type: "tick",
    });

    expect(edited.tools).toEqual(["node", "go"]);
    expect(templateOf(edited)).toBeNull();
    expect(
      templateOf(
        sheetReducer(edited, {
          tick: { id: "go", kind: "tools" },
          type: "tick",
        })
      )?.id
    ).toBe("web");
  });

  test("Bare leaves every app and tool off, and says so in the command", () => {
    const bare = after({ id: "bare", type: "template" });

    expect(bare.apps).toEqual([]);
    expect(bare.tools).toEqual([]);
    expect(commandOf(bare)).toContain(
      "--agents claude,codex --apps none --tools none"
    );
  });

  test("a chip toggles, and the list keeps the catalog's order", () => {
    const sheet = after(
      { tick: { id: "grok", kind: "agents" }, type: "tick" },
      { tick: { id: "claude", kind: "agents" }, type: "tick" },
      { tick: { id: "agy", kind: "agents" }, type: "tick" },
      { tick: { id: "orca", kind: "apps" }, type: "tick" },
      { tick: { id: "rex", kind: "apps" }, type: "tick" },
      { tick: { id: "rust", kind: "tools" }, type: "tick" },
      { tick: { id: "node", kind: "tools" }, type: "tick" }
    );

    expect(sheet.agents).toEqual(["codex", "agy", "grok"]);
    expect(sheet.apps).toEqual(["rex", "herdr", "orca", "agent-browser"]);
    expect(sheet.tools).toEqual(["python", "uv", "rust"]);
    expect(commandOf(sheet)).toContain(
      "--agents codex,agy,grok --apps rex,herdr,orca,agent-browser --tools python,uv,rust"
    );
  });

  test("a hub on a machine has a command at once, which trusts its key and joins nothing", () => {
    expect(commandOf(after())).toBe(
      `curl -fsSL ${INSTALL_URL} | sh -s -- up --name edge-7 --agents claude,codex --apps herdr,agent-browser --tools node,python,uv --spoke --trust=${KEY}`
    );
  });

  test("a hub on Cloudflare first makes a code, then the command carries it and says until when", () => {
    expect(runOf(after(), KEY, true)).toEqual({ kind: "mint" });

    const run = runOf(after({ minted: MINTED, type: "minted" }), KEY, true);

    expect(run).toMatchObject({ expiresAt: MINTED.expiresAt, kind: "ready" });
    expect(
      commandOf(after({ minted: MINTED, type: "minted" }), true)
    ).toEndWith(`--hub-url ${MINTED.url} --join=${MINTED.code}`);
  });

  test("a code is for one name: renaming drops it, and a code for an older name is not kept", () => {
    expect(
      runOf(
        after(
          { minted: MINTED, type: "minted" },
          { type: "name", value: "edge-8" }
        ),
        KEY,
        true
      )
    ).toEqual({ kind: "mint" });
    expect(
      after(
        { type: "name", value: "edge-8" },
        { minted: MINTED, type: "minted" }
      ).minted
    ).toBeNull();
  });

  test("a name typed with spaces around it keeps the code made for it", () => {
    expect(
      commandOf(
        after(
          { type: "name", value: " edge-7 " },
          { minted: MINTED, type: "minted" }
        ),
        true
      )
    ).toContain(`--join=${MINTED.code}`);
  });

  test("once its code expires, the sheet asks for a new one", () => {
    const expired = after(
      { minted: MINTED, type: "minted" },
      { code: MINTED.code, type: "expired" }
    );

    expect(runOf(expired, KEY, true)).toEqual({ kind: "mint" });
    expect(
      after(
        { minted: MINTED, type: "minted" },
        { code: "an-older-code", type: "expired" }
      ).minted
    ).toEqual(MINTED);
  });

  test("changing agents after the code keeps the code", () => {
    expect(
      commandOf(
        after(
          { minted: MINTED, type: "minted" },
          { tick: { id: "devin", kind: "agents" }, type: "tick" }
        ),
        true
      )
    ).toContain(`--agents claude,codex,devin --apps`);
  });

  test("over ssh, it needs a user and a host, and reads an empty port as 22", () => {
    const ssh = after({ type: "where", value: "ssh" });
    const run = runOf(ssh, KEY, false);

    expect(
      run.kind === "fix" ? Object.keys(run.problems).toSorted() : []
    ).toEqual(["host", "user"]);

    expect(
      commandOf(
        after(
          { type: "where", value: "ssh" },
          { field: "user", type: "ssh", value: " pun " },
          { field: "host", type: "ssh", value: "edge-7.example.com" }
        )
      )
    ).toStartWith("ssh -t pun@edge-7.example.com 'curl -fsSL");
  });

  test("over ssh, a port, jump host and key file each reach ssh, and a bad port is refused", () => {
    const base: SheetEvent[] = [
      { type: "where", value: "ssh" },
      { field: "user", type: "ssh", value: "pun" },
      { field: "host", type: "ssh", value: "edge-7" },
      { field: "jump", type: "ssh", value: "bastion.example.com" },
      { field: "identity", type: "ssh", value: "~/.ssh/edge" },
    ];

    expect(
      commandOf(after(...base, { field: "port", type: "ssh", value: "2222" }))
    ).toStartWith(
      "ssh -p 2222 -J bastion.example.com -i ~/.ssh/edge -t pun@edge-7 '"
    );
    expect(
      commandOf(after(...base, { field: "port", type: "ssh", value: "22x" }))
    ).toBe("fix");
  });

  test("switching back to the machine keeps what was typed for ssh", () => {
    const sheet = after(
      { type: "where", value: "ssh" },
      { field: "host", type: "ssh", value: "edge-7" },
      { type: "where", value: "paste" }
    );

    expect(sheet.ssh.host).toBe("edge-7");
    expect(commandOf(sheet)).toStartWith("curl");
  });

  test("a failure shows until the next try", () => {
    const failed = after({
      message: "The hub is not answering.",
      type: "failed",
    });

    expect(failed.failure).toBe("The hub is not answering.");
    expect(sheetReducer(failed, { type: "minting" })).toMatchObject({
      failure: null,
      minting: true,
    });
  });
});
