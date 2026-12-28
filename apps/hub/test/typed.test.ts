import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { z } from "zod";

import { carry, createMemory } from "@/lib/kept";
import { createMeStore } from "@/lib/me-store";
import { createHubStore } from "@/lib/store";
import { createTyped } from "@/lib/typed";

import { endVisits, visit } from "./support/visit";

GlobalRegistrator.register({ url: "https://hub.example.com/" });

afterAll(async () => {
  endVisits();
  await GlobalRegistrator.unregister();
});

const FORM = "#/projects/new";

const load = (entry: string, address: string) => {
  visit(entry);
  window.location.hash = address;

  const words = createMemory<string>();
  const memories: Parameters<typeof createTyped>[1] = new Map();

  carry(words, "words", z.string(), memories);

  return { typed: createTyped(() => window, memories), words };
};

const leaveTyped = (account: string) => {
  const { typed, words } = load("before", FORM);

  typed.isOf(account, true);
  words.keep("name", "shop");
  typed.ended();
};

beforeEach(() => {
  sessionStorage.clear();
});

describe("what was typed when the hub ended the session", () => {
  test("is back at its address once the same account is, and only once", () => {
    leaveTyped("4242");
    const first = load("after", "#/");
    first.typed.isOf("4242", true);

    expect(window.location.hash).toBe(FORM);
    expect(first.words.read("name")).toBe("shop");

    const second = load("later", "#/");
    second.typed.isOf("4242", true);

    expect(window.location.hash).toBe("#/");
    expect(second.words.read("name")).toBeUndefined();
  });

  test("is gone for another account, which leaves nothing of it in the tab", () => {
    leaveTyped("4242");
    const { typed, words } = load("after", "#/");
    typed.isOf("5151", true);

    expect(window.location.hash).toBe("#/");
    expect(words.read("name")).toBeUndefined();
    expect(sessionStorage).toHaveLength(0);
  });

  test("moves nobody who opened another page", () => {
    leaveTyped("4242");
    const { typed, words } = load("after", "#/machines");
    typed.isOf("4242", true);

    expect(window.location.hash).toBe("#/machines");
    expect(words.read("name")).toBeUndefined();
  });

  test("is nothing the page cannot read, whatever the tab holds", () => {
    sessionStorage.setItem("devbox-typed", '{"account":"4242","address":7}');
    const { typed, words } = load("after", "#/");
    typed.isOf("4242", true);

    expect(window.location.hash).toBe("#/");
    expect(words.read("name")).toBeUndefined();
  });
});

const answering = (said: () => Response) => async () => {
  await Promise.resolve();

  return said();
};

describe("a session", () => {
  test("ends once, when the hub says so, and not when the person signs out", async () => {
    let endings = 0;

    const heard = () => {
      endings += 1;
    };

    const ended = createHubStore(
      answering(() => new Response(null, { status: 401 }))
    );

    ended.onSessionEnd(heard);
    await ended.refresh();
    ended.markSignedOut();

    expect(endings).toBe(1);

    const left = createHubStore(
      answering(() => new Response(null, { status: 200 }))
    );

    left.onSessionEnd(heard);
    expect(await left.signOut()).toBe(true);
    expect(endings).toBe(1);
  });

  test("names its account before the page shows it, and says whether the page only opens", async () => {
    const told: (readonly [string, boolean])[] = [];
    let id = "4242";

    const me = createMeStore(
      answering(() =>
        Response.json({
          signIn: "ready",
          user: { id, image: null, login: "octocat", name: "", role: "owner" },
        })
      ),
      {
        onUser: (...each) => {
          told.push(each);
        },
      }
    );

    await me.refresh();
    id = "5151";
    await me.refresh();

    expect(told).toEqual([
      ["4242", true],
      ["5151", false],
    ]);
  });
});
