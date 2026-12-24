import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { Root } from "react-dom/client";

import type { Cloudflare } from "@/lib/machines";

const CLOUDFLARE = { kind: "token", zone: "example.com" } satisfies Cloudflare;

const SENTENCE =
  "Machines that are public stay public, but the hub can no longer publish or unpublish.";

interface Sent {
  method: string;
  path: string;
}

const sent: Sent[] = [];
const replies: ((status: number) => void)[] = [];

const answer = (status: number) => {
  for (const reply of replies.splice(0)) {
    reply(status);
  }
};

let root: Root | null = null;

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { promise, resolve } = Promise.withResolvers<number>();

          sent.push({
            method: request.method,
            path: new URL(request.url).pathname,
          });
          replies.push(resolve);

          return new window.Response("{}", {
            headers: { "content-type": "application/json" },
            status: await promise,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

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

afterAll(async () => {
  await GlobalRegistrator.unregister();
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

const buttonsNamed = (name: string) =>
  [...document.querySelectorAll("button")].filter(
    (button) => button.textContent === name
  );

const buttonNamed = (name: string) => {
  const [found] = buttonsNamed(name);

  if (found === undefined) {
    throw new Error(`no ${name} button`);
  }

  return found;
};

const pageText = () => document.body.textContent ?? "";

const question = () => {
  const found = document.querySelector<HTMLElement>('[role="dialog"]');

  if (found === null) {
    return null;
  }

  const name = found.getAttribute("aria-labelledby");

  return {
    element: found,
    name:
      name === null
        ? null
        : (document.querySelector(`#${name}`)?.textContent ?? null),
  };
};

const inQuestion = (name: string) => {
  const found = [
    ...(question()?.element.querySelectorAll("button") ?? []),
  ].find((button) => button.textContent === name);

  if (found === undefined) {
    throw new Error(`no ${name} in the question`);
  }

  return found;
};

const outsideQuestion = (name: string) =>
  buttonsNamed(name).filter(
    (button) => !(question()?.element.contains(button) ?? false)
  );

const pointer = (target: EventTarget, type: string) =>
  target.dispatchEvent(
    new window.PointerEvent(type, {
      bubbles: true,
      button: 0,
      cancelable: true,
      composed: true,
      pointerType: "mouse",
    })
  );

const mouse = (target: EventTarget, type: string) =>
  target.dispatchEvent(
    new window.MouseEvent(type, {
      bubbles: true,
      button: 0,
      cancelable: true,
      composed: true,
    })
  );

const press = async (target: HTMLElement) => {
  await step(() => {
    pointer(target, "pointerdown");
    mouse(target, "mousedown");

    if (target instanceof HTMLButtonElement) {
      target.focus();
    }
  });
  await step(() => {
    pointer(target, "pointerup");
    mouse(target, "mouseup");
    target.click();
  });
  await act(async () => {
    await Bun.sleep(0);
  });
};

const pressEscape = async () => {
  await step(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Escape",
      })
    );
  });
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
