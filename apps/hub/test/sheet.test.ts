import { describe, expect, test } from "bun:test";

import { INSTALL_URL } from "@/lib/recipe";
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
  test("starts on the machine, with Claude Code and Codex and no apps", () => {
    expect(startSheet("edge-7")).toMatchObject({
      agents: ["claude", "codex"],
      apps: [],
      name: "edge-7",
      where: "paste",
    });
  });

  test("a chip toggles, and the list keeps the catalog's order", () => {
    const sheet = after(
      { id: "grok", type: "agent" },
      { id: "claude", type: "agent" },
      { id: "agy", type: "agent" },
      { id: "orca", type: "app" },
      { id: "rex", type: "app" }
    );

    expect(sheet.agents).toEqual(["codex", "agy", "grok"]);
    expect(sheet.apps).toEqual(["rex", "orca"]);
    expect(commandOf(sheet)).toContain(
      "--agents codex,agy,grok --apps rex,orca"
    );
  });

  test("a hub on a machine has a command at once, which trusts its key and joins nothing", () => {
    expect(commandOf(after())).toBe(
      `curl -fsSL ${INSTALL_URL} | sh -s -- up --name edge-7 --agents claude,codex --spoke --trust=${KEY}`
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
          { id: "devin", type: "agent" }
        ),
        true
      )
    ).toContain(`--agents claude,codex,devin --spoke --trust=${KEY} --hub-url`);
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
