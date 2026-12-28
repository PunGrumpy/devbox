import { afterEach, describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";
import { turningOnStore } from "@/lib/turning-on";

import { openPlace } from "../dev/unseal";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { backedUp, bare, memoryHub, SEAL_KEY } from "./support/memory-hub";
import { settle, step } from "./support/step";
import { typeIn } from "./support/type-in";

const hub = memoryHub();
const { leave, show } = livePage(1440, 900, hub.answers);

const forgetStopped = async () => {
  hub.forget();
  turningOnStore.turnOn(
    [...turningOnStore.getTurnings().keys()].map((name) => ({
      machine: { name },
      place: null,
      was: null,
    }))
  );
  await settle();
  turningOnStore.forgetDone();
  hub.forget();
};

afterEach(forgetStopped);

const FIELDS = {
  "Access key ID": "made-up-key-id",
  "Account ID": "0123456789abcdef0123456789abcdef",
  Bucket: "made-up-bucket",
  "Secret access key": "made-up-secret-key",
};

const main = () => document.querySelector("main");
const said = () => main()?.textContent ?? "";

const buttons = () => [...(main()?.querySelectorAll("button") ?? [])];

const named = (name: string) =>
  buttons().find(
    (each) =>
      (each.getAttribute("aria-label") ?? each.textContent).startsWith(name) &&
      each.closest("[inert]") === null
  );

const field = (label: string) => {
  const id = [...document.querySelectorAll("label")].find(
    ({ textContent }) => textContent === label
  )?.htmlFor;

  return document.querySelector<HTMLInputElement>(`#${CSS.escape(id ?? "")}`);
};

const press = async (name: string) => {
  const target = named(name);

  if (target === undefined) {
    throw new Error(`no button says ${name}`);
  }

  await step(() => {
    target.click();
  });
  await settle();
};

const fill = async (fields: Readonly<Record<string, string>> = FIELDS) => {
  await step(() => {
    for (const [label, text] of Object.entries(fields)) {
      typeIn(field(label), text);
    }
  });
};

const open = async (
  machines: readonly Machine[],
  address = "#/backups/setup",
  role: Role = "owner"
) => {
  await show(address, machines, [], "signed-in", role);
};

const password = () =>
  /(?:[a-z0-9]{4}-){6}[a-z0-9]{4}/u.exec(said())?.[0] ?? "";

const submit = () =>
  main()?.querySelector<HTMLButtonElement>('button[type="submit"]');

const picks = () =>
  [
    ...(main()?.querySelectorAll<HTMLButtonElement>(
      "ul button[aria-pressed]"
    ) ?? []),
  ].map((each) => [
    each.textContent,
    each.disabled ? "no" : each.getAttribute("aria-pressed"),
  ]);

const keptIn = (storage: Storage) =>
  Array.from({ length: storage.length }, (_, index) => {
    const key = storage.key(index) ?? "";

    return `${key} ${storage.getItem(key) ?? ""}`;
  });

const opened = () =>
  hub.asks
    .toSorted((a, b) => a.machine.localeCompare(b.machine))
    .map(({ settings }) =>
      settings === undefined ? null : openPlace(SEAL_KEY, settings)
    );

describe("turning backups on", () => {
  test("waits until the person says the password is saved", async () => {
    await open([bare("edge-7")]);
    await fill();

    expect(password()).not.toBe("");
    expect(submit()?.getAttribute("aria-disabled")).toBe("true");
    expect(said()).toContain("Save the password first");

    await press("Turn on");
    expect(hub.asks).toEqual([]);

    await press("I saved it somewhere else");
    expect(submit()?.getAttribute("aria-disabled")).toBe("false");

    await press("Turn on");
    expect(hub.asks).toHaveLength(1);
  });

  test("leads to the first field that is wrong, and sends nothing", async () => {
    await open([bare("edge-7")]);
    await fill({ ...FIELDS, Bucket: "Not A Bucket" });
    await press("I saved it somewhere else");
    await press("Turn on");

    expect(hub.asks).toEqual([]);
    expect(document.activeElement).toBe(field("Bucket"));
    expect(field("Bucket")?.getAttribute("aria-invalid")).toBe("true");
  });

  test("seals the settings to each machine, with a folder of its own and the password on the page", async () => {
    await open([bare("edge-7"), bare("lab-3")]);
    await fill();

    const words = password();

    await press("I saved it somewhere else");
    await press("Turn on");

    expect(hub.asks.map(({ act }) => act)).toEqual(["turn-on", "turn-on"]);
    expect(opened()).toEqual(
      ["edge-7", "lab-3"].map((folder) => ({
        folder,
        bucket: FIELDS.Bucket,
        endpoint: `https://${FIELDS["Account ID"]}.r2.cloudflarestorage.com`,
        keyId: FIELDS["Access key ID"],
        password: words,
        region: "auto",
        secret: FIELDS["Secret access key"],
      }))
    );
  });

  test("leaves no key and no password in an address, in storage or in what is sent", async () => {
    await open([bare("edge-7"), bare("lab-3")]);
    await fill();

    const secrets = [password(), ...Object.values(FIELDS)];

    await press("I saved it somewhere else");
    await press("Turn on");
    await leave();

    const left = [
      ...hub.sent,
      location.href,
      document.cookie,
      JSON.stringify(history.state),
      ...keptIn(localStorage),
      ...keptIn(sessionStorage),
    ].join("\n");

    expect(hub.asks).toHaveLength(2);

    for (const secret of secrets) {
      expect(secret).not.toBe("");
      expect(left).not.toContain(secret);
    }
  });

  test("makes another password each time the page is opened", async () => {
    await open([bare("edge-7")]);

    const first = password();

    await leave();
    await open([bare("edge-7")]);

    expect(password()).not.toBe(first);
  });

  test("takes a password the person has, and asks for no tick", async () => {
    await open([bare("edge-7")]);
    await fill();
    await press("I have one already");
    await press("Turn on");

    expect(hub.asks).toEqual([]);
    expect(document.activeElement).toBe(field("Password"));

    await fill({ Password: "a phrase of my own" });
    await press("Turn on");

    expect(opened()).toMatchObject([{ password: "a phrase of my own" }]);
  });
});

describe("a machine that stopped", () => {
  test("says why and what to do, and is tried again with nothing typed again", async () => {
    hub.ends.set("lab-3", {
      code: 23,
      lines: ["backups: opened the settings"],
    });
    await open([bare("edge-7"), bare("lab-3")]);
    await fill();
    await press("I saved it somewhere else");
    await press("Turn on");

    expect(document.querySelector("[role=alert]")?.textContent).toBe(
      "The storage refused these keys for this bucket. Check the bucket’s name, and that the keys may read and write in it."
    );

    hub.ends.clear();
    await press("Try again on lab-3");

    const [, before, after] = opened();

    expect(hub.asks.at(-1)?.machine).toBe("lab-3");
    expect(before?.folder).toBe("lab-3");
    expect(after).toEqual(before);
    expect(document.querySelector("[role=alert]")).toBeNull();
  });

  test("gets what the person corrected meanwhile", async () => {
    hub.ends.set("edge-7", { code: 24, lines: [] });
    await open([bare("edge-7")]);
    await fill();
    await press("I saved it somewhere else");
    await press("Turn on");
    await fill({ Bucket: "the-right-bucket" });
    await press("Try again on edge-7");

    expect(opened().map((place) => place?.bucket)).toEqual([
      FIELDS.Bucket,
      "the-right-bucket",
    ]);
  });

  test("after it kept the settings is sent none, unless the person changed them", async () => {
    hub.ends.set("edge-7", {
      code: 28,
      lines: ["backups: kept the settings"],
    });
    await open([bare("edge-7")]);
    await fill();
    await press("I saved it somewhere else");
    await press("Turn on");
    await press("Try again on edge-7");
    await fill({ Bucket: "another-bucket" });
    await press("Try again on edge-7");

    expect(opened().map((place) => place?.bucket)).toEqual([
      FIELDS.Bucket,
      undefined,
      "another-bucket",
    ]);
  });

  test("after it kept the settings is tried again from a page opened anew, with nothing filled in", async () => {
    hub.ends.set("edge-7", {
      code: 28,
      lines: ["backups: kept the settings"],
    });
    await open([bare("edge-7")]);
    await fill();
    await press("I saved it somewhere else");
    await press("Turn on");
    await leave();
    await open([bare("edge-7")]);

    expect(said()).toContain("devbox up stopped");

    await press("Try again");

    expect(opened().map((place) => place === null)).toEqual([false, true]);
  });

  test("shows what the machine said where it took nothing", async () => {
    hub.refuses.set("edge-7", "edge-7 is busy with another run.");
    await open([bare("edge-7")]);
    await fill();
    await press("I saved it somewhere else");
    await press("Turn on");

    expect(document.querySelector("[role=alert]")?.textContent).toBe(
      "edge-7 is busy with another run."
    );
    expect(named("Try again on edge-7")).toBeDefined();
  });
});

describe("the first backup", () => {
  test("hands focus from the button to the link that takes its place", async () => {
    await open([bare("edge-7")]);
    await fill();
    await press("I saved it somewhere else");
    await step(() => {
      submit()?.focus();
    });
    await press("Turn on");

    expect(document.activeElement?.textContent).toBe("See backups");
  });

  test("shows on the machine's row until it ended, with its size", async () => {
    await open([bare("edge-7")]);
    await fill();
    await press("I saved it somewhere else");
    await press("Turn on");

    expect(said()).toContain("Making the first backup");

    await open([backedUp("edge-7", { running: true })]);
    expect(said()).toContain("Making the first backup");

    await open([backedUp("edge-7")]);
    expect(said()).toContain("Backed up, 48 MB");
    expect(said()).toContain("See backups");
  });

  test("says why it failed and offers another", async () => {
    await open([bare("edge-7")]);
    await fill();
    await press("I saved it somewhere else");
    await press("Turn on");
    await open([
      backedUp(
        "edge-7",
        { why: "the bucket has no room left" },
        {
          backup: {
            at: "2026-12-02T10:02:00Z",
            last: "failed",
            workedAt: null,
          },
        }
      ),
    ]);

    expect(document.querySelector("[role=alert]")?.textContent).toBe(
      "The bucket has no room left. Backups are on, and the next one comes tonight."
    );

    await step(() => {
      named("Back up now on edge-7")?.focus();
    });
    await press("Back up now on edge-7");
    expect(hub.asks.at(-1)).toEqual({ act: "run", machine: "edge-7" });

    await open([backedUp("edge-7", { running: true })]);
    expect(named("Back up now on edge-7")).toBeUndefined();
    expect(document.activeElement?.tagName).toBe("LI");
  });
});

describe("which machines", () => {
  test("are those with no backups yet, and each other one says why it is not picked", async () => {
    await open([
      bare("edge-7"),
      backedUp("build-2"),
      machine("lab-3", { state: "offline" }),
      machine("node-9"),
      bare("node-12"),
      machine("win-1", { spoke: "untrusted" }),
      bare("mini-5", {
        backupSetup: {
          off: false,
          place: null,
          running: false,
          sealTo: SEAL_KEY.sealTo,
          snapshots: [],
          takes: [],
          timer: "none",
          why: null,
        },
        kind: "mac",
      }),
    ]);

    expect(picks()).toEqual([
      ["Every machine with no backup yet2", "true"],
      ["edge-7", "true"],
      ["build-2Backs up to Cloudflare R2 now. Pick it to move it.", "false"],
      ["lab-3Offline. It can be picked once it reports again.", "no"],
      ["node-9Its devbox is too old for this. Update it first.", "no"],
      ["node-12", "true"],
      ["win-1It does not trust this hub’s key, so the hub cannot ask.", "no"],
      ["mini-5A Mac has no systemd to start one each night.", "no"],
    ]);
  });

  test("is the one the address names, and says what comes of its older backups", async () => {
    await open(
      [bare("edge-7"), backedUp("build-2")],
      "#/backups/setup?machine=build-2"
    );

    expect(picks()).toEqual([
      ["edge-7", "false"],
      ["build-2Backs up to Cloudflare R2 now. Pick it to move it.", "true"],
    ]);
    expect(said()).toContain(
      "Those backups stay where they are, and only the password from before opens them."
    );
  });

  test("keep their place in the list as they get backups", async () => {
    await open([bare("edge-7"), bare("lab-3")]);
    await fill();
    await press("I saved it somewhere else");
    await press("Turn on");
    await open([backedUp("edge-7"), backedUp("lab-3")]);

    expect(picks()).toEqual([
      ["Every machine with no backup yet2", "true"],
      ["edge-7", "true"],
      ["lab-3", "true"],
    ]);
    expect(said()).not.toContain("the password from before");
  });
});

describe("a member", () => {
  test("reads who may set backups up, and finds no field", async () => {
    await open([bare("edge-7")], "#/backups/setup", "member");

    expect(main()?.querySelectorAll("input")).toHaveLength(0);
    expect(said()).toContain("Setting up backups");
    expect(said()).not.toContain("Your password");
  });
});
