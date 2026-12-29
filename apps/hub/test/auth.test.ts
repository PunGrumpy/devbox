import { describe, expect, test } from "bun:test";

import {
  describeGitHubError,
  githubCallbackUrl,
  githubSettings,
  githubSettingsText,
  requestGitHubSignIn,
  requestLogout,
  requestSignInWay,
} from "@/lib/auth";
import type { FetchLike } from "@/lib/auth";
import { createHubStore } from "@/lib/store";
import { NOT_ANSWERING } from "@/lib/wait";

const sampleSnapshot = {
  generatedAt: "2026-11-27T02:49:48Z",
  history: {
    latency: { "edge-7": [18] },
    sampleSeconds: 60,
    startedAt: "2026-11-26T02:50:00Z",
    states: { "edge-7": "1" },
  },
  key: "hub-public-key-sample",
  latest: { t3: "0.1.14" },
  machines: [
    {
      here: false,
      kind: "computer",
      name: "edge-7",
      spoke: "trusted",
      state: "online",
      t3: {
        environmentId: "id",
        label: "edge-7",
        latencyMs: 18,
        link: null,
        url: "https://edge-7.example.com",
        version: "0.1.14",
      },
      tailscale: null,
      vitals: null,
    },
  ],
  tailscale: true,
};

const failingFetch: FetchLike = () => {
  throw new Error("offline");
};

const createRecorder = (status: number) => {
  const seen: { init: RequestInit | undefined; url: string }[] = [];

  const post: FetchLike = (url, init) => {
    seen.push({ init, url });

    return new Response(null, { status });
  };

  return { post, seen };
};

describe("requestLogout", () => {
  test("posts to /api/logout", async () => {
    const recorder = createRecorder(204);

    await requestLogout(recorder.post);
    const [call] = recorder.seen;

    expect(call?.url).toBe("/api/logout");
    expect(call?.init?.method).toBe("POST");
    expect(call?.init?.cache).toBe("no-store");
  });
});

const USER = {
  id: "4242",
  image: null,
  login: "made-up-user",
  name: "Made Up",
};

describe("requestSignInWay", () => {
  test("a hub that is ready says so, with the GitHub user it is signed in as", async () => {
    expect(
      await requestSignInWay(() =>
        Response.json({ signIn: "ready", user: USER })
      )
    ).toEqual({ signIn: "ready", user: USER });
  });

  test("a hub that is ready with nobody signed in has no user", async () => {
    expect(
      await requestSignInWay(() =>
        Response.json({ signIn: "ready", user: null })
      )
    ).toEqual({ signIn: "ready", user: null });
  });

  test("a hub without GitHub sign-in set up says so", async () => {
    expect(
      await requestSignInWay(() =>
        Response.json({ signIn: "not-set-up", user: null })
      )
    ).toEqual({ signIn: "not-set-up" });
  });

  test("a reply it cannot read, or none, offers the GitHub button, which says what goes wrong", async () => {
    const ready = { guest: null, signIn: "ready", user: null } as const;

    expect(
      await requestSignInWay(() => Response.json({ github: false, user: null }))
    ).toEqual(ready);
    expect(
      await requestSignInWay(() => Response.json({ signIn: "token" }))
    ).toEqual(ready);
    expect(await requestSignInWay(failingFetch)).toEqual(ready);
    expect(
      await requestSignInWay(() => new Response(null, { status: 405 }))
    ).toEqual(ready);
  });
});

describe("requestGitHubSignIn", () => {
  test("asks the hub for GitHub's sign-in address and comes back to /", async () => {
    const seen: { readonly init?: RequestInit; readonly url: string }[] = [];

    const started = await requestGitHubSignIn((url, init) => {
      seen.push({ init, url });

      return Response.json({
        redirect: true,
        url: "https://github.com/login/oauth/authorize?client_id=made-up",
      });
    });

    expect(started).toEqual({
      ok: true,
      url: "https://github.com/login/oauth/authorize?client_id=made-up",
    });
    expect(seen[0]?.url).toBe("/api/auth/sign-in/social");
    expect(seen[0]?.init?.method).toBe("POST");
    expect(seen[0]?.init?.body).toBe(
      JSON.stringify({ callbackURL: "/", provider: "github" })
    );
  });

  test("says GitHub sign-in is not set up when the hub answers 503", async () => {
    expect(
      await requestGitHubSignIn(() =>
        Response.json({ error: "not set up" }, { status: 503 })
      )
    ).toEqual({
      message:
        "GitHub sign-in is not set up on this hub, so nobody can sign in.",
      ok: false,
    });
  });

  test("says so when the hub gives no address", async () => {
    const refused = await requestGitHubSignIn(
      () => new Response(null, { status: 401 })
    );

    const unanswered = await requestGitHubSignIn(failingFetch);

    expect(refused).toEqual({
      message:
        "The hub could not start a GitHub sign-in. Try again. If it stays, look at the hub's log.",
      ok: false,
    });
    expect(unanswered).toEqual({
      message: NOT_ANSWERING,
      ok: false,
    });
  });
});

describe("describeGitHubError", () => {
  test("names an account the hub does not let in", () => {
    expect(describeGitHubError("not_allowed")).toBe(
      "That GitHub account may not use this hub."
    );
    expect(describeGitHubError("access_denied")).toBe(
      "GitHub did not sign you in. Try again."
    );
    expect(describeGitHubError(null)).toBeNull();
  });
});

describe("createHubStore", () => {
  test("tracks loading, signed-out, signed-in and not-answering states beside the snapshot", async () => {
    const replies: (() => Response)[] = [
      () => Response.json({ error: "sign in" }, { status: 401 }),
      () => Response.json(sampleSnapshot, { status: 200 }),
      () => new Response(null, { status: 502 }),
      () => Response.json({ error: "expired" }, { status: 401 }),
    ];

    const store = createHubStore(() => {
      const reply = replies.shift();

      if (reply === undefined) {
        throw new Error("unexpected request");
      }

      return reply();
    });

    expect(store.getHubState()).toEqual({ snapshot: null, status: "loading" });

    await store.refresh();
    expect(store.getHubState()).toEqual({
      snapshot: null,
      status: "signed-out",
    });

    await store.refresh();
    expect(store.getHubState().status).toBe("signed-in");
    expect(store.getHubState().snapshot?.machines[0]?.name).toBe("edge-7");

    await store.refresh();
    expect(store.getHubState().status).toBe("not-answering");
    expect(store.getHubState().snapshot?.machines[0]?.name).toBe("edge-7");

    await store.refresh();
    expect(store.getHubState()).toEqual({
      snapshot: null,
      status: "signed-out",
    });
  });

  test("signOut posts to /api/logout and drops the snapshot", async () => {
    const seen: string[] = [];

    const store = createHubStore((url) => {
      seen.push(url);

      if (url === "/api/machines") {
        return Response.json(sampleSnapshot, { status: 200 });
      }

      return new Response(null, { status: 204 });
    });

    await store.refresh();
    expect(store.getHubState().status).toBe("signed-in");

    await store.signOut();
    expect(seen).toEqual(["/api/machines", "/api/logout"]);
    expect(store.getHubState()).toEqual({
      snapshot: null,
      status: "signed-out",
    });
  });

  test("a second press while signing out waits for the first", async () => {
    const logout = Promise.withResolvers<Response>();
    let asked = 0;

    const store = createHubStore(async () => {
      asked += 1;

      return await logout.promise;
    });

    const both = [store.signOut(), store.signOut()];

    logout.resolve(new Response(null, { status: 204 }));

    expect(await Promise.all(both)).toEqual([true, true]);
    expect(asked).toBe(1);
  });

  test("a refresh asked while signing out does not sign the page back in", async () => {
    const list = Promise.withResolvers<Response>();
    const logout = Promise.withResolvers<Response>();

    const store = createHubStore(async (url) =>
      url === "/api/logout" ? await logout.promise : await list.promise
    );

    const leaving = store.signOut();
    const refreshed = store.refresh();

    logout.resolve(new Response(null, { status: 204 }));
    await leaving;
    list.resolve(Response.json(sampleSnapshot, { status: 200 }));
    await refreshed;

    expect(store.getHubState()).toEqual({
      snapshot: null,
      status: "signed-out",
    });
  });

  test.each([
    ["refuses", () => new Response(null, { status: 500 })],
    [
      "cannot be reached",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ] as const)(
    "a hub that %s when you sign out leaves you signed in, and signOut says so",
    async (_, logout) => {
      const store = createHubStore((url) =>
        url === "/api/logout"
          ? logout()
          : Response.json(sampleSnapshot, { status: 200 })
      );

      expect(await store.signOut()).toBe(false);
      expect(store.getHubState().status).toBe("signed-in");
    }
  );

  test("a sign-out whose answer was lost still signs the page out", async () => {
    const store = createHubStore((url) => {
      if (url === "/api/logout") {
        throw new TypeError("Failed to fetch");
      }

      return new Response(null, { status: 401 });
    });

    expect(await store.signOut()).toBe(true);
    expect(store.getHubState().status).toBe("signed-out");
  });

  test("a page that signed out stays signed out when the hub then fails to answer", async () => {
    const store = createHubStore((url) =>
      url === "/api/logout"
        ? new Response(null, { status: 204 })
        : new Response(null, { status: 502 })
    );

    await store.signOut();
    await store.refreshAfterChange();

    expect(store.getHubState().status).toBe("signed-out");
  });

  test("a hub that never answers counts as not answering after the timeout, and keeps the last snapshot", async () => {
    let answered = false;

    const store = createHubStore(
      async () => {
        if (answered) {
          return await Promise.withResolvers<Response>().promise;
        }

        answered = true;

        return Response.json(sampleSnapshot, { status: 200 });
      },
      { timeoutMs: 20 }
    );

    await store.refresh();
    await store.refresh();

    expect(store.getHubState().status).toBe("not-answering");
    expect(store.getHubState().snapshot?.machines[0]?.name).toBe("edge-7");
  });

  test("a second refresh while the hub is slow waits on the first request instead of sending another", async () => {
    const deferred = Promise.withResolvers<Response>();
    let requests = 0;

    const store = createHubStore(async () => {
      requests += 1;

      return await deferred.promise;
    });

    const first = store.refresh();
    const second = store.refresh();
    deferred.resolve(Response.json(sampleSnapshot, { status: 200 }));
    await Promise.all([first, second]);

    expect(requests).toBe(1);
    expect(store.getHubState().status).toBe("signed-in");
  });

  test("markSignedOut drops the snapshot and ignores an older in-flight poll", async () => {
    const deferred = Promise.withResolvers<Response>();
    const store = createHubStore(async () => await deferred.promise);

    const pending = store.refresh();
    store.markSignedOut();

    expect(store.getHubState()).toEqual({
      snapshot: null,
      status: "signed-out",
    });

    deferred.resolve(Response.json(sampleSnapshot, { status: 200 }));
    await pending;

    expect(store.getHubState()).toEqual({
      snapshot: null,
      status: "signed-out",
    });
  });
});

describe("setting up GitHub sign-in", () => {
  test("the callback URL is the page's own address and GitHub's callback path", () => {
    expect(githubCallbackUrl("https://hub.example.com")).toBe(
      "https://hub.example.com/api/auth/callback/github"
    );
    expect(githubCallbackUrl("https://edge-7.tail1234.ts.net:3780")).toBe(
      "https://edge-7.tail1234.ts.net:3780/api/auth/callback/github"
    );
  });

  test("the settings to copy fill in HUB_URL with the page's address and leave the rest to fill", () => {
    expect(githubSettingsText("https://hub.example.com")).toBe(
      [
        "HUB_URL=https://hub.example.com",
        "GITHUB_CLIENT_ID=",
        "GITHUB_CLIENT_SECRET=",
        "HUB_GITHUB_USERS=",
      ].join("\n")
    );
  });

  test("each setting says in one sentence what it is, and none holds a secret", () => {
    const settings = githubSettings("https://hub.example.com");

    expect(settings.map(({ name }) => name)).toEqual([
      "HUB_URL",
      "GITHUB_CLIENT_ID",
      "GITHUB_CLIENT_SECRET",
      "HUB_GITHUB_USERS",
    ]);

    for (const { about } of settings) {
      expect(about.split(". ")).toHaveLength(1);
      expect(about.endsWith(".")).toBe(true);
    }

    expect(settings.filter(({ value }) => value !== "")).toHaveLength(1);
  });
});
