import { afterAll, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ActionNotice, ActionResult } from "@/components/actions";
import { RetryView, UpdateView } from "@/components/attention";
import type { MachineActionState } from "@/lib/actions";
import type { Machine } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import { reportOf, setupReducer, setupStart } from "@/lib/setup";
import type { SetupEvent, SetupState } from "@/lib/setup";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name,
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const DISABLED = 'disabled=""';

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join("");

const unclicked = () => {
  throw new Error("nothing is clicked in this test");
};

const controlOf = (current: MachineActionState | null) => ({
  handleCancel: unclicked,
  handleConfirm: unclicked,
  handleGone: unclicked,
  handleTrigger: unclicked,
  name: "edge-9",
  state: current,
  zone: null,
});

const updateHtml = (state: MachineActionState | null) =>
  renderToStaticMarkup(<UpdateView control={controlOf(state)} />);

const updateView = (state: MachineActionState | null) =>
  textOf(updateHtml(state));

describe("Update in Needs a look", () => {
  const updateDone = {
    action: "update",
    message: "Asked edge-9 to update.",
    ok: true,
    phase: "done",
    run: "20261202T102000000Z-new000",
    url: null,
  } satisfies MachineActionState;

  const notice = (eligible: readonly ("pair" | "update")[], showLog = true) =>
    renderToStaticMarkup(
      <ActionNotice
        control={controlOf(updateDone)}
        eligible={eligible}
        showLog={showLog}
      />
    );

  test("cannot be sent twice while the hub is asked", () => {
    expect(updateView({ action: "update", phase: "sending" })).toContain(
      "Updating…Asking edge-9 to update…"
    );
    expect(updateHtml({ action: "update", phase: "sending" })).toContain(
      DISABLED
    );
  });

  test("tells assistive tech the button is busy, and keeps room for both of its words", () => {
    const idle = updateHtml(null);
    const sending = updateHtml({ action: "update", phase: "sending" });

    expect(idle).toContain('aria-busy="false"');
    expect(idle).toContain('data-other="Updating…"');
    expect(sending).toContain('aria-busy="true"');
    expect(sending).toContain('data-other="Update"');
  });

  test("says why it failed and can be tried again", () => {
    const state = {
      action: "update",
      message: "edge-9 refused the update or did not answer.",
      ok: false,
      phase: "done",
      run: null,
      url: null,
    } satisfies MachineActionState;

    expect(updateView(state)).toContain(
      "Updateedge-9 refused the update or did not answer."
    );
    expect(updateHtml(state)).not.toContain(DISABLED);
  });

  test("goes away once the hub takes it, and says what happens next", () => {
    const text = updateView({
      action: "update",
      message:
        "Asked edge-9 to update. Its version changes here within a few minutes.",
      ok: true,
      phase: "done",
      run: null,
      url: null,
    });

    expect(text).not.toContain("Update");
    expect(text).toContain("Asked edge-9 to update.");
  });

  test("an Update answer with a run shows its log under the result", () => {
    const html = renderToStaticMarkup(
      <ActionResult
        name="edge-9"
        onDismiss={() => {}}
        state={{
          action: "update",
          message: "Asked edge-9 to update.",
          ok: true,
          phase: "done",
          run: "20261202T102000000Z-new000",
          url: null,
        }}
      />
    );

    expect(html).toContain('aria-label="Log of the run"');
  });

  test("a run notice stays when Update is no longer eligible and can be closed", () => {
    const html = notice(["pair"]);

    expect(html).toContain("Asked edge-9 to update.");
    expect(html).toContain('aria-label="Log of the run"');
    expect(html).toContain('aria-label="Close log"');
  });

  test("a hidden run notice goes away when Update is no longer eligible", () => {
    expect(notice(["pair"], false)).toBe("");
  });

  test("an eligible Update notice without its log keeps the message", () => {
    const html = notice(["update"], false);

    expect(html).toContain("Asked edge-9 to update.");
    expect(html).not.toContain('aria-label="Log of the run"');
  });

  test("an Update answer without a run does not show a log", () => {
    const html = renderToStaticMarkup(
      <ActionResult
        name="edge-9"
        onDismiss={() => {}}
        state={{
          action: "update",
          message: "Asked edge-9 to update.",
          ok: true,
          phase: "done",
          run: null,
          url: null,
        }}
      />
    );

    expect(html).not.toContain('aria-label="Log of the run"');
  });
});

const answered = (ok: boolean) =>
  ({
    action: "update",
    message: "edge-9 answered.",
    phase: "done",
    run: null,
    url: null,
    ok,
  }) satisfies MachineActionState;

const focusAfter = async (ok: boolean, linked = true) => {
  const list = document.createElement("ul");
  const root = createRoot(list);

  const show = async (state: MachineActionState | null) => {
    await act(async () => {
      root.render(
        <li>
          {linked ? <a href="#/machines/edge-9">edge-9</a> : null}
          <UpdateView control={controlOf(state)} />
        </li>
      );
      await Promise.resolve();
    });
  };

  document.body.append(list);
  await show(null);
  list.querySelector("button")?.focus();
  await show({ action: "update", phase: "sending" });
  await show(answered(ok));

  const { activeElement } = document;

  const focused =
    activeElement === document.body ? null : activeElement?.textContent;

  await act(async () => {
    root.unmount();
    await Promise.resolve();
  });
  list.remove();

  return focused;
};

describe("where the keyboard is after Update", () => {
  test("is the row's link once the hub took it and the button is gone", async () => {
    expect(await focusAfter(true)).toBe("edge-9");
  });

  test("is the answer in a row with no link, as on a machine's Overview", async () => {
    expect(await focusAfter(true, false)).toContain("edge-9 answered.");
  });

  test("is the button again when it failed", async () => {
    expect(await focusAfter(false)).toBe("Update");
  });
});

const CHOSE = {
  agents: ["claude", "grok"],
  apps: [],
  tools: [],
  skills: [],
} satisfies Spec;

const lacking = machine("edge-9", {
  chosen: CHOSE,
  installed: { agents: ["claude"], tools: [] },
  runs: [],
});

const retry = (events: readonly SetupEvent[]) => {
  let state: SetupState = setupStart(reportOf(lacking));

  for (const event of events) {
    state = setupReducer(state, event);
  }

  return renderToStaticMarkup(
    <RetryView
      machine={lacking}
      onRetry={() => {
        throw new Error("nothing is clicked in this test");
      }}
      state={state}
    />
  );
};

const SENDING: SetupEvent = { runs: null, type: "sending" };

describe("Try again in Needs a look", () => {
  test("sends what the machine chose", () => {
    const html = retry([]);

    expect(textOf(html)).toBe("Try again");
    expect(html).not.toContain(DISABLED);
  });

  test("cannot be sent twice while the hub is asked", () => {
    const html = retry([SENDING]);

    expect(textOf(html)).toBe("Applying…Asking edge-9 to change what it has…");
    expect(html).toContain(DISABLED);
  });

  test("says why it failed and can be tried again", () => {
    const html = retry([
      SENDING,
      {
        ok: false,
        run: null,
        sent: CHOSE,
        text: "edge-9 refused the change or did not answer.",
        type: "answered",
      },
    ]);

    expect(textOf(html)).toBe(
      "Try againedge-9 refused the change or did not answer."
    );
    expect(html).not.toContain(DISABLED);
  });

  test("stays off once the hub takes it", () => {
    const html = retry([
      SENDING,
      {
        ok: true,
        run: null,
        sent: CHOSE,
        text: "taken",
        type: "answered",
      },
    ]);

    expect(textOf(html)).toBe("Try againAsked edge-9 to set itself up again.");
    expect(html).toContain(DISABLED);
  });
});
