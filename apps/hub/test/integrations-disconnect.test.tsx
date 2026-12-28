import { afterEach, describe, expect, test } from "bun:test";

import type { Root } from "react-dom/client";

import type { Cloudflare } from "@/lib/machines";

import {
  buttonNamed,
  buttonsNamed,
  heldHub,
  inQuestion,
  outsideQuestion,
  pageText,
  press,
  pressEscape,
  question,
} from "./support/held-hub";
import { step } from "./support/step";

const CLOUDFLARE = { kind: "token", zone: "example.com" } satisfies Cloudflare;

const SENTENCE =
  "Machines that are public stay public, but the hub can no longer publish or unpublish.";

const { answer, replies, sent } = heldHub();

let root: Root | null = null;

const { createRoot } = await import("react-dom/client");
const { IntegrationPage } = await import("@/components/integrations");
const { refresh } = await import("@/lib/store");

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  sent.length = 0;
  replies.length = 0;
  document.body.replaceChildren();
});

const shown = async (cloudflare: Cloudflare | null) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(<IntegrationPage cloudflare={cloudflare} id="cloudflare" />);
  });
};

const connected = async () => {
  await shown(CLOUDFLARE);
};

const takesBack = async (
  disconnect: HTMLButtonElement,
  how: () => Promise<void>
) => {
  await press(disconnect);

  expect(question()?.name).toBe(SENTENCE);

  await how();

  expect(question()).toBeNull();
  expect(pageText()).not.toContain(SENTENCE);
  expect(disconnect.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(disconnect);
};

describe("Disconnect on Cloudflare's page", () => {
  test("asks in a popover on its button, with focus on Cancel, and sends nothing yet", async () => {
    await connected();
    await press(buttonNamed("Disconnect"));

    expect(sent).toEqual([]);
    expect(question()?.name).toBe(SENTENCE);
    expect(document.activeElement).toBe(inQuestion("Cancel"));

    const [asked, ...more] = outsideQuestion("Disconnect");

    expect(more).toEqual([]);
    expect(asked?.disabled).toBe(false);
    expect(asked?.getAttribute("aria-expanded")).toBe("true");
  });

  test("sends the disconnect once it is confirmed, and says how it went", async () => {
    await connected();
    await press(buttonNamed("Disconnect"));
    await press(inQuestion("Disconnect"));

    expect(sent).toEqual([{ method: "DELETE", path: "/api/cloudflare" }]);
    expect(question()).toBeNull();
    expect(pageText()).toContain("Forgetting the Cloudflare login…");
    expect(buttonNamed("Disconnecting…").disabled).toBe(true);

    await step(() => {
      answer(403);
    });

    expect(sent).toHaveLength(1);
    expect(pageText()).not.toContain("Forgetting the Cloudflare login…");
    expect(pageText()).toContain("The hub refused the request.");
    expect(buttonNamed("Disconnect").disabled).toBe(false);
    expect(document.activeElement).toBe(buttonNamed("Disconnect"));
  });

  test("asks for the page anew once it worked, past a list asked for before", async () => {
    const older = refresh();

    await connected();
    await press(buttonNamed("Disconnect"));
    await press(inQuestion("Disconnect"));

    const [olderList, disconnect] = replies.splice(0);

    await step(() => {
      disconnect?.(204);
    });

    expect(sent.map(({ path }) => path)).toEqual([
      "/api/machines",
      "/api/cloudflare",
      "/api/machines",
    ]);

    await step(() => {
      olderList?.(200);
      answer(200);
    });
    await older;
  });

  test("keeps focus in the Cloudflare card once the hub is disconnected and the button is gone", async () => {
    await connected();
    await press(buttonNamed("Disconnect"));
    await press(inQuestion("Disconnect"));
    await step(() => {
      root?.render(<IntegrationPage cloudflare={null} id="cloudflare" />);
    });

    expect(buttonsNamed("Disconnect")).toEqual([]);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.querySelector("input")).not.toBeNull();
  });

  test("keeps focus in the Cloudflare card once the hub is connected and the form is gone", async () => {
    await shown(null);
    document.querySelector("input")?.focus();
    await step(() => {
      root?.render(<IntegrationPage cloudflare={CLOUDFLARE} id="cloudflare" />);
    });

    expect(document.querySelector("input")).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.contains(buttonNamed("Disconnect"))).toBe(
      true
    );
  });

  test("takes the question back on Cancel, Escape and a press on itself, and sends nothing", async () => {
    await connected();

    const disconnect = buttonNamed("Disconnect");

    await takesBack(disconnect, async () => {
      await press(inQuestion("Cancel"));
    });
    await takesBack(disconnect, pressEscape);
    await takesBack(disconnect, async () => {
      await press(disconnect);
    });

    expect(sent).toEqual([]);
  });
});
