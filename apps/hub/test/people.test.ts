import { describe, expect, test } from "bun:test";

import {
  leaveQuestion,
  loginIn,
  lowerQuestion,
  requestAdd,
  requestLeave,
  requestPeople,
  requestRole,
} from "@/lib/people";
import type { Person } from "@/lib/people";
import { createPeopleStore } from "@/lib/people-store";

const OCTOCAT: Person = {
  id: "5151",
  isFixed: false,
  login: "octocat",
  role: "member",
};

const FIXED: Person = { id: "4242", isFixed: true, login: null, role: "owner" };

const hub = (answer: Response) => {
  const asked: unknown[] = [];

  return {
    asked,
    request: async (url: string, init?: RequestInit) => {
      const { body: sent = null, method = "GET" } = init ?? {};

      asked.push([method, url, sent]);
      await Promise.resolve();

      return answer.clone();
    },
  };
};

const late = async () => {
  await Promise.resolve();
  throw new DOMException("late", "TimeoutError");
};

describe("a GitHub login someone types", () => {
  test("is read with an @ or spaces around it, and nothing else is", () => {
    expect(loginIn(" @octocat ")).toBe("octocat");
    expect(loginIn("mona-lisa_corp")).toBe("mona-lisa_corp");
    expect(loginIn("a".repeat(100))).toBe("a".repeat(100));
    expect(loginIn("a".repeat(101))).toBeNull();
    expect(loginIn("mona lisa")).toBeNull();
    expect(loginIn("-mona")).toBeNull();
    expect(loginIn("https://github.com/mona")).toBeNull();
    expect(loginIn("")).toBeNull();
  });
});

describe("what the page asks the hub about people", () => {
  test("reads the list, and says so when it cannot", async () => {
    const { request } = hub(Response.json({ people: [FIXED, OCTOCAT] }));

    expect(await requestPeople(request)).toEqual({
      ok: true,
      value: [FIXED, OCTOCAT],
    });
    expect(
      await requestPeople(hub(Response.json({ people: [{ id: 1 }] })).request)
    ).toMatchObject({ message: "The hub did not say who may use it." });
    expect(
      await requestPeople(hub(Response.json({}, { status: 401 })).request)
    ).toMatchObject({
      signedOut: true,
    });
  });

  test("adds by login, changes and removes by id", async () => {
    const adding = hub(Response.json(OCTOCAT, { status: 201 }));
    const changing = hub(Response.json(OCTOCAT));

    expect(await requestAdd("octocat", "member", adding.request)).toMatchObject(
      { ok: true }
    );
    expect(await requestRole(OCTOCAT, "viewer", changing.request)).toEqual({
      ok: true,
      value: "viewer",
    });
    expect(await requestLeave(OCTOCAT, changing.request)).toMatchObject({
      ok: true,
    });
    expect([...adding.asked, ...changing.asked]).toEqual([
      ["POST", "/api/people", '{"login":"octocat","role":"member"}'],
      ["PUT", "/api/people/5151", '{"role":"viewer"}'],
      ["DELETE", "/api/people/5151", null],
    ]);
  });

  test("says why the hub refused in the hub's own words", async () => {
    const said =
      "This takes the role of owner, and yours is member. An owner of this hub can change it.";

    const { request } = hub(Response.json({ error: said }, { status: 403 }));

    const refused = { message: said, ok: false, signedOut: false } as const;

    expect(
      await Promise.all([
        requestAdd("octocat", "viewer", request),
        requestRole(OCTOCAT, "owner", request),
        requestLeave(OCTOCAT, request),
      ])
    ).toEqual([refused, refused, refused]);
  });

  test("says that the hub may have done it when no answer came", async () => {
    expect(await requestAdd("octocat", "viewer", late)).toMatchObject({
      message:
        "The hub did not answer in time, and may have added octocat. The list below shows whether it did.",
    });
  });
});

describe("what an owner hears first", () => {
  test("a removal leaves a one-time code and a paired device as they are", () => {
    for (const isYou of [true, false]) {
      const said = leaveQuestion(OCTOCAT, isYou);

      expect(said).toContain("one-time code");
      expect(said).toContain("10 minutes");
      expect(said).toContain("paired with T3 Code stays paired");
    }

    expect(leaveQuestion(OCTOCAT, false)).toStartWith(
      "Remove octocat from this hub?"
    );
    expect(leaveQuestion(OCTOCAT, true)).toStartWith(
      "Remove yourself from this hub?"
    );
    expect(lowerQuestion("member")).toContain("Only another owner");
  });
});

describe("the list as a store", () => {
  test("asks while something shows it, and keeps what it last read when the hub stops saying", async () => {
    let status = 200;
    let signedOut = 0;
    let asked = 0;
    let heard = 0;

    const store = createPeopleStore(
      async () => {
        asked += 1;
        await Promise.resolve();

        return Response.json(
          status === 200
            ? { people: [OCTOCAT] }
            : { error: "Its disk is full." },
          { status }
        );
      },
      () => {
        signedOut += 1;
      }
    );

    await store.refresh();
    expect(asked).toBe(0);

    const stop = store.subscribe(() => {
      heard += 1;
    });

    await store.refresh();
    expect(store.getState()).toEqual({ people: [OCTOCAT], why: null });
    expect(heard).toBeGreaterThan(0);

    status = 503;
    await store.refresh();
    expect(store.getState()).toEqual({
      people: [OCTOCAT],
      why: "Its disk is full.",
    });

    status = 401;
    await store.refresh();
    expect(signedOut).toBe(1);

    stop();
    expect(store.getState().people).toBeNull();
  });
});
