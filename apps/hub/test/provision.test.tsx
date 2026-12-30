import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";

import { helpPart } from "@/components/help-part";
import { NewMachine } from "@/components/new-machine";
import { hubProblem } from "@/lib/blueprint";
import type { Machine } from "@/lib/machines";
import { provisionReducer, START, takenName } from "@/lib/provision";
import type { ProvisionEvent } from "@/lib/provision";

import { machine } from "./support/machine";
import { settle, settledStep, step } from "./support/step";

let answer = { body: "{}", status: 503 };
const asked: string[] = [];

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { pathname } = new URL(request.url);

          if (!pathname.startsWith("/bones/")) {
            asked.push(pathname);
          }

          await Promise.resolve();

          return new window.Response(answer.body, {
            headers: { "content-type": "application/json" },
            status: answer.status,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");

// WARNING: a busy machine reads a late file slower than a test waits.
await helpPart.ask();

const after = (...events: readonly ProvisionEvent[]) => {
  let state = START;

  for (const event of events) {
    state = provisionReducer(state, event);
  }

  return state;
};

const CODE = "made-up-code";

const minted = {
  code: CODE,
  expiresAt: "2026-12-02T10:10:00Z",
  name: "edge-7",
};

const NAMED = { field: "name", type: "typed", value: "edge-7" } as const;

const MINTED = [
  NAMED,
  { ask: 1, type: "minting" },
  { minted, ask: 1, type: "minted" },
] as const satisfies readonly ProvisionEvent[];

describe("the state of the New machine page", () => {
  test("never keeps a private key, and says so until the field changes", () => {
    const refused = after({
      field: "sshKeys",
      type: "typed",
      value: "-----BEGIN OPENSSH PRIVATE KEY-----",
    });

    expect(refused.draft.sshKeys).toBe("");
    expect(refused.refusedKey).toBe(true);
    expect(
      provisionReducer(refused, {
        field: "sshKeys",
        type: "typed",
        value: "ssh-ed25519 AAAAmadeup dev@laptop",
      }).refusedKey
    ).toBe(false);
  });

  test("keeps what was typed for each provider while another is chosen", () => {
    const { draft } = after(
      { key: "type", type: "at", value: "cx23" },
      { type: "provider", value: "digitalocean" },
      { type: "provider", value: "hetzner" }
    );

    expect(draft.at.hetzner.type).toBe("cx23");
  });

  test("a new name drops the code made for the old one, and any other change keeps it", () => {
    expect(after(...MINTED, { ...NAMED, value: "edge-8" }).phase.kind).toBe(
      "editing"
    );
    expect(after(...MINTED, { op: "journal", type: "op" }).phase.kind).toBe(
      "minted"
    );
  });

  test("an answer to an earlier try changes nothing", () => {
    const { phase } = after(
      NAMED,
      { ask: 1, type: "minting" },
      { ...NAMED, value: "edge-8" },
      { ask: 2, type: "minting" },
      { minted, ask: 1, type: "minted" }
    );

    expect(phase).toEqual({ ask: 2, kind: "minting" });
  });

  test.each([
    ["while the code lasts", []],
    ["after it ran out", [{ code: CODE, type: "expired" }]],
  ] as const satisfies readonly [string, readonly ProvisionEvent[]][])(
    "a machine that reports %s has arrived",
    (_when, more) => {
      const { phase } = after(...MINTED, ...more, {
        machines: [machine("edge-7")],
        type: "listed",
      });

      expect(phase).toEqual({ kind: "arrived", name: "edge-7" });
    }
  );

  test("the end of an earlier code leaves the one shown", () => {
    expect(
      after(...MINTED, { code: "made-up-earlier", type: "expired" }).phase
    ).toEqual({ kind: "minted", minted });
  });

  test("another machine reporting is not the one it waits for", () => {
    expect(
      after(...MINTED, { machines: [machine("core-4")], type: "listed" }).phase
        .kind
    ).toBe("minted");
  });

  test("making another keeps the draft and clears the name", () => {
    const { draft, phase } = after(
      ...MINTED,
      { key: "type", type: "at", value: "cx23" },
      { machines: [machine("edge-7")], type: "listed" },
      { type: "again" }
    );

    expect(phase.kind).toBe("editing");
    expect(draft.name).toBe("");
    expect(draft.at.hetzner.type).toBe("cx23");
  });

  test("a name the hub has is taken in any case", () => {
    expect(takenName([machine("Edge-7")], " edge-7 ")).toContain("Edge-7");
    expect(takenName([machine("edge-7")], "edge-8")).toBeNull();
  });
});

const KEY = "A".repeat(43);

describe("a hub that cannot make the code", () => {
  test("off Cloudflare says so in place of the form", () => {
    const html = renderToStaticMarkup(
      <NewMachine enroll={false} hubKey={KEY} machines={[]} way="provider" />
    );

    expect(html).toContain("Only a hub on Cloudflare can make the code");
    expect(html).not.toContain("<form");
  });

  test("with no key says to set one", async () => {
    const root = createRoot(document.body);

    await settledStep(() => {
      root.render(
        <NewMachine enroll hubKey={null} machines={[]} way="provider" />
      );
    });
    await settle();

    expect(document.body.textContent).toContain("HUB_KEY");
    expect(document.querySelector("form")).toBeNull();

    await settledStep(() => {
      root.unmount();
    });
  });

  test.each([
    [
      "with a key no machine takes",
      { trust: "short", url: "https://hub.example.com" },
    ],
    [
      "at an address with no https",
      { trust: KEY, url: "http://hub.example.com" },
    ],
  ])("%s has a problem to show in place of the form", (_what, hub) => {
    expect(hubProblem(hub)).not.toBeNull();
    expect(
      hubProblem({ trust: KEY, url: "https://hub.example.com" })
    ).toBeNull();
  });
});

const field = (label: string) => {
  const id = [...document.querySelectorAll("label")].find(
    ({ textContent }) => textContent === label
  )?.htmlFor;

  return document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `#${CSS.escape(id ?? "")}`
  );
};

const type = async (label: string, value: string) => {
  const input = field(label);

  await step(() => {
    if (input !== null) {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(input),
        "value"
      )?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
};

const press = async (words: string) => {
  await settledStep(() => {
    [...document.querySelectorAll("button")]
      .find(({ textContent }) => textContent === words)
      ?.click();
  });
};

const fill = async () => {
  await type("Name", "edge-7");
  await type("Server type", "cx23");
  await type("Location", "nbg1");
  await type("Image", "ubuntu-24.04");
  await type(
    "Public SSH keys, one on each line",
    "ssh-ed25519 AAAAmadeup dev@laptop"
  );
};

const words = () => document.body.textContent;

describe("the form", () => {
  let root: Root | null = null;

  afterEach(async () => {
    await step(() => {
      root?.unmount();
    });
    root = null;
    asked.length = 0;
    document.body.replaceChildren();
  });

  afterAll(async () => {
    await GlobalRegistrator.unregister();
  });

  const show = async (machines: readonly Machine[] = []) => {
    if (root === null) {
      const host = document.createElement("div");
      document.body.append(host);
      root = createRoot(host);
    }

    const shown = root;

    await step(() => {
      shown.render(
        <NewMachine enroll hubKey={KEY} machines={machines} way="provider" />
      );
    });
  };

  test("asks the hub for no code until every field is right, and goes to the first that is not", async () => {
    await show();
    await press("Make a code");

    expect(asked).toEqual([]);
    expect(document.activeElement).toBe(field("Name"));
    expect(words()).toContain("Fill this in.");
  });

  test("shows the code masked, and keeps it out of the command and the file", async () => {
    answer = {
      body: JSON.stringify({
        code: CODE,
        name: "edge-7",
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
      }),
      status: 201,
    };
    await show();
    await fill();
    await press("Make a code");

    expect(asked).toEqual(["/api/enroll"]);
    expect(words()).toContain("devbox provision apply edge-7.json");
    expect(words()).toContain("Run this in bash or zsh, in the folder");
    expect(words()).toContain("Waiting for edge-7 to connect");
    expect(words()).not.toContain(CODE);
    expect(document.activeElement?.textContent).toContain("Copy code");

    await press("Show");

    expect(words().split(CODE)).toHaveLength(2);

    await show([machine("edge-7")]);

    expect(words()).toContain("edge-7 is connected.");
    expect(words()).not.toContain(CODE);
    expect(document.querySelector("fieldset")?.disabled).toBe(true);

    await press("Make another");

    expect(document.activeElement).toBe(field("Name"));
  });

  test("says why when the hub makes no code, and lets the person try again", async () => {
    answer = { body: "{}", status: 503 };
    await show();
    await fill();
    await press("Make a code");

    expect(document.querySelector("[role=alert]")?.textContent).toBe(
      "The hub did not give an answer this page can read. Try again."
    );
    expect(document.querySelector("button[type=submit]")?.textContent).toBe(
      "Make a code"
    );
  });

  test("asks for no password and no provider token", async () => {
    await show();

    expect(document.querySelector("input[type=password]")).toBeNull();
    expect(words()).toContain("This page never asks for one.");
  });
});
