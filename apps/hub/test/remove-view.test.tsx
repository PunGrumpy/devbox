import { afterEach, describe, expect, test } from "bun:test";

import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import type { Machine } from "@/lib/machines";
import { reportOf, setupStart } from "@/lib/setup";

import {
  buttonNamed,
  buttonsNamed,
  heldHub,
  inQuestion,
  pageText,
  press,
  pressEscape,
  question,
} from "./support/held-hub";
import { machine as machineNamed } from "./support/machine";
import { settledStep } from "./support/step";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const LEAVE = "devbox leave --trust=hub-key-1";
const REFUSED = 502;

const machine = (over: Partial<Machine> = {}) =>
  machineNamed("edge-7", { runs: [], ...over });

const { answer, sent } = heldHub();

let root: Root | null = null;

const { createRoot } = await import("react-dom/client");
const { useMachineControls } = await import("@/components/machine-card");

const { MachineActions, MachineTop } =
  await import("@/components/machine-view");

const { useRemoval } = await import("@/components/remove");

afterEach(async () => {
  await settledStep(() => {
    root?.unmount();
  });
  root = null;
  await settledStep(() => {
    answer(503);
  });
  sent.length = 0;
  document.body.replaceChildren();
});

interface TopProps {
  enroll?: boolean;
  hubKey?: string | null;
  of: Machine;
}

const Top = ({ enroll = false, hubKey = "hub-key-1", of }: TopProps) => {
  const controls = useMachineControls(of, null, null);

  const removal = useRemoval({
    enroll,
    hubKey,
    control: controls.action,
    machine: of,
  });

  return (
    <>
      <MachineActions
        controls={controls}
        machine={of}
        removal={removal}
        stuck={false}
      />
      <MachineTop
        controls={controls}
        idBase="m"
        items={[]}
        machine={of}
        now={NOW}
        removal={removal}
        setup={setupStart(reportOf(of))}
        stuck={false}
        tab="overview"
      />
    </>
  );
};

const render = async (page: ReactNode) => {
  await settledStep(() => {
    root?.render(page);
  });
};

const mount = async (page: ReactNode) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await render(page);
};

const trigger = () =>
  document.querySelector<HTMLButtonElement>(
    'button[aria-label="More actions for edge-7"]'
  );

const open = async () => {
  await settledStep(() => {
    trigger()?.click();
  });

  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
};

const chooseLast = async () => {
  const items = await open();

  await settledStep(() => {
    items.at(-1)?.click();
  });

  return items.at(-1)?.textContent;
};

const refusedOn = async (enroll: boolean) => {
  await mount(<Top enroll={enroll} of={machine()} />);
  await chooseLast();
  await press(inQuestion("Remove from hub"));
  await settledStep(() => {
    answer(REFUSED);
  });
};

describe("Remove from hub in a machine's menu", () => {
  test("comes last, asks first and then sends one leave", async () => {
    await mount(<Top of={machine()} />);

    expect(await chooseLast()).toBe("Remove from hub");
    expect(sent).toEqual([]);
    expect(question()?.name).toBe(
      "edge-7 stops trusting this hub and forgets its join token, and its daemon stops once no hub is left. Its agents, apps, tools, skills and files stay on edge-7. Adding it again takes a new install."
    );
    expect(document.activeElement).toBe(inQuestion("Cancel"));

    await pressEscape();

    expect(question()).toBeNull();
    expect(document.activeElement).toBe(trigger());

    await chooseLast();
    await press(inQuestion("Remove from hub"));

    expect(sent).toEqual([
      { method: "POST", path: "/api/machines/edge-7/leave" },
    ]);
    expect(question()).toBeNull();
  });

  test("says that a public machine must be unpublished first, with nothing to confirm", async () => {
    const published = machine({
      tunnel: { url: "https://t3-edge-7.example.com" },
    });

    await mount(<Top enroll of={published} />);
    await chooseLast();

    expect(question()?.name).toBe(
      "edge-7 is public. Unpublish it first, then remove it."
    );
    expect(
      [...(question()?.element.querySelectorAll("button") ?? [])].map(
        ({ textContent }) => textContent
      )
    ).toEqual(["Close"]);

    await press(inQuestion("Close"));

    expect(question()).toBeNull();
    expect(sent).toEqual([]);
  });

  test("on a hub on a machine, says what to run on one with no spoke, with nothing to confirm", async () => {
    await mount(<Top of={machine({ spoke: null })} />);

    expect(await chooseLast()).toBe("Remove from hub");
    expect(question()?.element.textContent).toContain(LEAVE);
    expect(document.activeElement).toBe(inQuestion("Close"));
    expect(sent).toEqual([]);
  });

  test("is not there where the hub can neither ask nor say what to run", async () => {
    await mount(<Top of={machine({ spoke: "untrusted" })} />);

    expect(trigger()).toBeNull();

    await render(<Top hubKey={null} of={machine({ spoke: null })} />);

    expect(trigger()).toBeNull();
  });

  test("on a hub on Cloudflare, forgets a machine that does not take its requests, and says what is left to run", async () => {
    await mount(<Top enroll of={machine({ spoke: "untrusted" })} />);

    expect(await chooseLast()).toBe("Forget on the hub only");
    expect(question()?.element.textContent).toContain(
      `${LEAVE} --hub-url https://hub.example.com`
    );

    await press(inQuestion("Forget on the hub only"));

    expect(sent).toEqual([{ method: "DELETE", path: "/api/machines/edge-7" }]);
  });

  test("a removal no longer offered takes its question along, and leaves the next one to press", async () => {
    await mount(<Top enroll of={machine()} />);
    await chooseLast();
    await render(<Top enroll of={machine({ spoke: "untrusted" })} />);

    expect(question()).toBeNull();
    expect(await chooseLast()).toBe("Forget on the hub only");
    expect(question()).not.toBeNull();
  });
});

describe("a machine that would not leave", () => {
  test("can be forgotten on the hub alone, after a question that leaves the refusal in its place", async () => {
    await refusedOn(true);

    const refusal = document.querySelector("header [aria-live]")?.textContent;

    expect(refusal).toContain("edge-7");

    await press(buttonNamed("Forget on the hub only"));

    expect(document.activeElement).toBe(inQuestion("Cancel"));
    expect(question()?.element.textContent).toContain(LEAVE);
    expect(document.querySelector("header [aria-live]")?.textContent).toBe(
      refusal ?? ""
    );

    await pressEscape();

    expect(document.activeElement).toBe(buttonNamed("Forget on the hub only"));

    await press(buttonNamed("Forget on the hub only"));
    await press(inQuestion("Forget on the hub only"));

    expect(sent).toEqual([
      { method: "POST", path: "/api/machines/edge-7/leave" },
      { method: "DELETE", path: "/api/machines/edge-7" },
    ]);
  });

  test("on a hub on a machine, is told what to run there instead, until it is asked again", async () => {
    await refusedOn(false);

    expect(pageText()).toContain(LEAVE);
    expect(buttonsNamed("Forget on the hub only")).toEqual([]);

    await chooseLast();
    await press(inQuestion("Remove from hub"));

    expect(pageText()).not.toContain(LEAVE);
  });
});
