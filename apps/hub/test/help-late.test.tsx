import { afterAll, expect, mock, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { project } from "./support/projects";
import { settle, settledStep } from "./support/step";

const ANSWERS = new Map<string, unknown>([
  ["/api/login", { signIn: "not-set-up" }],
  ["/api/notice-places", { canSave: false, places: [] }],
  [
    "/api/projects",
    {
      generatedAt: "2026-12-02T10:00:00Z",
      projects: [
        project("shop", {
          unreadLines: { first: [{ line: 1, why: "has no =" }], more: 0 },
        }),
      ],
    },
  ],
]);

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) =>
          await Promise.resolve(
            new window.Response(
              JSON.stringify(ANSWERS.get(new URL(request.url).pathname)),
              { headers: { "content-type": "application/json" } }
            )
          ),
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const words = Promise.withResolvers<null>();

await mock.module("@/components/help-code", async () => {
  await words.promise;

  return { HelpText: () => "What to do" };
});

const { createRoot } = await import("react-dom/client");
const { LoginGate } = await import("@/components/login");
const { noticePlacesStore } = await import("@/lib/notice-places-store");
const { projectsStore } = await import("@/lib/projects-store");

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

test("what needs the words about it waits for them, so nothing moves when they come", async () => {
  const root = createRoot(document.body);

  let heard = 0;

  const hear = () => {
    heard += 1;
  };

  const stops = [projectsStore, noticePlacesStore].map(({ subscribe }) =>
    subscribe(hear)
  );

  await settledStep(() => {
    root.render(<LoginGate />);
  });
  await settle();

  expect(document.querySelector(".shell")).not.toBeNull();
  expect(projectsStore.getState().phase).toBe("asking");
  expect(noticePlacesStore.getState().rows).toBeNull();
  expect(heard).toBe(0);

  words.resolve(null);
  await settle();

  expect(document.querySelector(".shell")).toBeNull();
  expect(document.body.textContent).toContain("What to do");
  expect(projectsStore.getState().phase).toBe("ready");
  expect(noticePlacesStore.getState().rows?.canSave).toBe(false);

  for (const stop of stops) {
    stop();
  }

  await settledStep(() => {
    root.unmount();
  });
});
