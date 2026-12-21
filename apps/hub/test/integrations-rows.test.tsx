import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { Root } from "react-dom/client";

import { Integrations } from "@/components/integrations";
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

beforeAll(() => {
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
});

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
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(<Integrations cloudflare={cloudflare} />);
  });
};

const connected = async () => {
  await shown(CLOUDFLARE);
};

const buttonsNamed = (name: string) =>
  [...document.querySelectorAll("button")].filter(
    (button) =>
      button.textContent === name || button.getAttribute("aria-label") === name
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

describe("Disconnect in Integrations", () => {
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

  test("keeps focus in the Cloudflare row once the hub is disconnected and the button is gone", async () => {
    await connected();
    await press(buttonNamed("Disconnect"));
    await press(inQuestion("Disconnect"));
    await step(() => {
      root?.render(<Integrations cloudflare={null} />);
    });

    expect(buttonsNamed("Disconnect")).toEqual([]);
    expect(document.activeElement).not.toBe(document.body);
    expect(
      document.activeElement?.contains(buttonNamed("Connect Cloudflare"))
    ).toBe(true);
  });

  test("keeps focus in the Cloudflare row once the hub is connected and the form is gone", async () => {
    await shown(null);
    await press(buttonNamed("Connect Cloudflare"));
    expect(document.activeElement).toBe(document.querySelector("input"));
    await step(() => {
      root?.render(<Integrations cloudflare={CLOUDFLARE} />);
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

describe("a row in Integrations", () => {
  test("opens on its command, and shuts on a second press with focus still on its button", async () => {
    await shown(null);

    const button = buttonNamed("Set up instabox");
    await press(button);

    expect(document.querySelector("pre")?.textContent).toContain(
      "instabox-setup.sh"
    );
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-label")).toBe("Close instabox");

    await press(button);

    expect(document.querySelector("pre")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
  });

  test("shuts the row that was open when another opens", async () => {
    await shown(null);
    await press(buttonNamed("Connect Cloudflare"));
    await press(buttonNamed("Set up MCP"));

    expect(document.querySelector("input")).toBeNull();
    expect(document.querySelectorAll("pre")).toHaveLength(1);
    expect(document.querySelector("pre")?.textContent).toContain(
      "https://hub.example.com/mcp"
    );
  });

  test("says what the hub is connected to, with no form to open", async () => {
    await connected();

    expect(pageText()).toContain("Connected to example.com with an API token.");
    expect(buttonsNamed("Connect Cloudflare")).toEqual([]);
  });

  test("keeps the form open and says why when Cloudflare refuses the token", async () => {
    await shown(null);
    await press(buttonNamed("Connect Cloudflare"));

    const input = document.querySelector("input");

    if (input === null) {
      throw new Error("no token field");
    }

    await step(() => {
      Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )?.set?.call(input, "made-up-token");
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    await press(buttonNamed("Connect"));
    await step(() => {
      answer(400);
    });

    expect(document.querySelector('[role="alert"]')?.textContent).toBe(
      "That does not look like a Cloudflare API token."
    );
    expect(document.querySelector("input")).not.toBeNull();
  });
});
