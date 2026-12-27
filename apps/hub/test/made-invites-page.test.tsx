import { afterAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { settledStep } from "./support/step";

const owner = (id: string, login: string) => ({
  id,
  login,
  image: null,
  name: "",
  role: "owner",
});

let user = owner("4242", "octocat");

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          await Promise.resolve();

          return new URL(request.url).pathname === "/api/login"
            ? new window.Response(
                JSON.stringify({ user, guest: null, signIn: "ready" })
              )
            : new window.Response("{}", { status: 503 });
        },
      },
    },
  },
  url: "https://hub.example.com/#/machines",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { Hub } = await import("@/components/hub");
const { madeInvitesStore } = await import("@/lib/made-invites");
const { meStore } = await import("@/lib/me-store");

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

test("another account in the same tab does not see the links made before it", async () => {
  const root = createRoot(document.body);

  await settledStep(() => {
    root.render(<Hub />);
  });
  await settledStep();
  await settledStep(() => {
    madeInvitesStore.begin()(
      {
        expiresAt: "2026-07-31T00:00:00.000Z",
        for: "hubot",
        id: "7",
        link: "https://hub.example.com/#/invite/made-up",
        role: "viewer",
      },
      true
    );
  });
  await settledStep(() => {
    void meStore.refresh();
  });

  expect(madeInvitesStore.getState()).toHaveLength(1);

  user = owner("5151", "hubot");
  await settledStep(() => {
    void meStore.refresh();
  });
  await settledStep();

  expect(madeInvitesStore.getState()).toEqual([]);

  await settledStep(() => {
    root.unmount();
  });
});
