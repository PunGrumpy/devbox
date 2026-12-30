import { afterAll, beforeEach, expect, setSystemTime, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { askOnce } from "@/lib/ask-once";
import { ASK_EARLY } from "@/lib/early";

let asked: string[] = [];

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          asked.push(new URL(request.url).pathname);

          return await Promise.resolve(
            new window.Response(String(asked.length))
          );
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

const openPage = async (before = "") => {
  const script = `${before}${ASK_EARLY};export{}//${crypto.randomUUID()}`;

  await import(`data:text/javascript,${encodeURIComponent(script)}`);
};

const machines = async () => {
  const answer = await askOnce("/api/machines", { cache: "no-store" });

  return await answer.text();
};

beforeEach(() => {
  asked = [];
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

test("the page takes the answer it asked for before its own code was here, and asks anew after that", async () => {
  await openPage();
  expect(asked).toEqual(["/api/machines", "/api/projects", "/api/login"]);

  expect(await machines()).toBe("1");
  expect(asked).toHaveLength(3);

  expect(await machines()).toBe("4");
  expect(asked.at(-1)).toBe("/api/machines");
});

test("the page asks again where the early question had no answer", async () => {
  await openPage("const fetch=()=>Promise.reject(new Error('away'));");
  expect(asked).toEqual([]);

  expect(await machines()).toBe("1");
});

test("a change never takes an early answer, and makes the others old", async () => {
  await openPage();
  await askOnce("/api/machines", { method: "POST" });
  expect(asked).toHaveLength(4);

  expect(await machines()).toBe("5");
});

test("an early answer that nobody took is old after ten seconds", async () => {
  await openPage();
  setSystemTime(Date.now() + 11_000);

  expect(await machines()).toBe("4");

  setSystemTime();
});

test("who gives up on the hub gives up on an early answer too", async () => {
  await openPage("const fetch=()=>new Promise(()=>{});");

  const [answer] = await Promise.allSettled([
    askOnce("/api/login", { signal: AbortSignal.timeout(5) }),
  ]);

  expect(answer.status).toBe("rejected");
  expect(asked).toEqual([]);
});
