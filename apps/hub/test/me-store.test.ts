import { afterAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { draftPlace, onForget } from "@/lib/dotfiles-forget";
import { createMeStore } from "@/lib/me-store";
import type { Role } from "@/lib/roles";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const user = (role: Role) => ({
  id: "4242",
  image: null,
  login: "octocat",
  name: "",
  role,
});

const noAnswer = () => Response.error();

const following = () => {
  let answer: () => Response = noAnswer;
  let heard = 0;
  let startedOver = 0;

  const store = createMeStore(
    async () => {
      await Promise.resolve();

      return answer();
    },
    {
      pollMs: 60_000,
      startOver: () => {
        startedOver += 1;
      },
    }
  );

  const stop = store.subscribe(() => {
    heard += 1;
  });

  return {
    ...store,
    answer: (next: () => Response) => {
      answer = next;
    },
    heard: () => heard,
    startedOver: () => startedOver,
    stop,
  };
};

const signedIn = (role: Role) => () =>
  Response.json({ signIn: "ready", user: user(role) });

test("stops waiting once the hub was asked, even when it does not say who reads the page", async () => {
  const me = following();

  expect(me.getState()).toEqual({ asked: false, user: null });
  await me.refresh();
  expect(me.getState()).toEqual({ asked: true, user: null });
  me.stop();
});

test("follows a role that an owner changes meanwhile, and tells only of a change", async () => {
  const me = following();

  me.answer(signedIn("owner"));
  await me.refresh();
  await me.refresh();
  expect(me.getState().user?.role).toBe("owner");
  expect(me.heard()).toBe(1);

  me.answer(signedIn("viewer"));
  await me.refresh();
  expect(me.getState().user?.role).toBe("viewer");
  expect(me.heard()).toBe(2);
  me.stop();
});

test("keeps the role it last heard while the hub does not answer", async () => {
  const me = following();

  me.answer(signedIn("member"));
  await me.refresh();
  me.answer(noAnswer);
  await me.refresh();

  expect(me.getState().user?.role).toBe("member");
  me.stop();
});

test("reads a person whose role is one it does not know as one without a role", async () => {
  const me = following();

  me.answer(() =>
    Response.json({
      signIn: "ready",
      user: { ...user("owner"), role: "auditor" },
    })
  );
  await me.refresh();

  expect(me.getState().user?.login).toBe("octocat");
  expect(me.getState().user?.role).toBeUndefined();
  me.stop();
});

const otherAccount = () =>
  Response.json({
    signIn: "ready",
    user: { ...user("owner"), id: "5151", login: "hubot" },
  });

test("shows nobody and starts the page over once another account answers", async () => {
  const me = following();

  me.answer(signedIn("owner"));
  await me.refresh();
  me.answer(noAnswer);
  await me.refresh();
  expect(me.startedOver()).toBe(0);

  me.answer(otherAccount);
  await me.refresh();

  expect(me.startedOver()).toBe(1);
  expect(me.getState()).toEqual({ asked: false, user: null });
  expect(me.heard()).toBe(2);
  me.stop();
});

test("starts over for another account after a session that ended on the page too", async () => {
  const me = following();

  me.answer(signedIn("owner"));
  await me.refresh();
  me.stop();

  me.answer(otherAccount);
  await me.refresh();

  expect(me.startedOver()).toBe(1);
  expect(me.getState().user).toBeNull();
});

test("keeps what the person who signs in did not save, and nobody else's", async () => {
  const me = following();
  const [mine, theirs] = [draftPlace("4242", "a"), draftPlace("5151", "a")];
  sessionStorage.setItem(mine, "{}");
  sessionStorage.setItem(theirs, "{}");
  me.answer(signedIn("owner"));
  await me.refresh();

  expect(sessionStorage.getItem(mine)).toBe("{}");
  expect(sessionStorage.getItem(theirs)).toBeNull();
  me.stop();
});

test("forgets all of it before it starts over for another account", async () => {
  const me = following();
  let forgot = 0;

  const stop = onForget(() => {
    forgot += 1;
  });

  me.answer(signedIn("owner"));
  await me.refresh();
  sessionStorage.setItem(draftPlace("4242", "a"), "{}");
  expect(forgot).toBe(0);
  me.answer(otherAccount);
  await me.refresh();

  expect(forgot).toBe(1);
  expect(sessionStorage).toHaveLength(0);
  stop();
  me.stop();
});
