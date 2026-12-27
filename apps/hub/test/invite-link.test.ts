import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { createInviteLink } from "@/lib/invite-link";

const TOKEN = "t".repeat(43);
const OTHER = "o".repeat(43);

GlobalRegistrator.register({ url: "https://hub.example.com/" });

const tab = (hash = `#/invite/${TOKEN}`) => {
  window.history.replaceState(null, "", hash);
};

const closes: (() => void)[] = [];

const opened = () => {
  const link = createInviteLink(() => window);
  const close = link.subscribe(() => null);
  closes.push(close);

  return { close, link };
};

afterEach(() => {
  for (const close of closes.splice(0)) {
    close();
  }

  sessionStorage.clear();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

describe("the link a tab was opened with", () => {
  test("leaves the address at once, and its history too", () => {
    const before = window.history.length;
    tab();
    const { link } = opened();

    expect(link.getState()).toEqual({ isWanted: false, token: TOKEN });
    expect(window.location.href).toBe("https://hub.example.com/#/");
    expect(window.history.length).toBe(before);
  });

  test("is still there when GitHub sends the tab back, with the press remembered", () => {
    tab();
    const first = opened();
    first.link.want();
    first.close();

    expect(opened().link.getState()).toEqual({
      isWanted: true,
      token: TOKEN,
    });
  });

  test("is gone from the tab once dropped", () => {
    tab();
    const { close, link } = opened();
    link.drop();
    close();

    expect(link.getState()).toBeNull();
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);
    expect(opened().link.getState()).toBeNull();
  });

  test("a second link takes the first one's place and waits for its own press", () => {
    tab();
    const first = opened();
    first.link.want();
    first.close();
    tab(`#/invite/${OTHER}`);

    expect(opened().link.getState()).toEqual({
      isWanted: false,
      token: OTHER,
    });
  });

  test("opened in a tab that shows the hub already is read too", () => {
    tab("#/machines");
    const { link } = opened();
    tab();
    window.dispatchEvent(new Event("hashchange"));

    expect(link.getState()?.token).toBe(TOKEN);
    expect(window.location.hash).toBe("#/");
  });

  test("no other page of the hub is a link", () => {
    tab("#/settings/people");

    expect(opened().link.getState()).toBeNull();
    expect(window.location.hash).toBe("#/settings/people");
  });
});
