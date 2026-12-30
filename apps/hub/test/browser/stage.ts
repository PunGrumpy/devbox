import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { text } from "node:stream/consumers";

import { z } from "zod";

import {
  ANSWER_HEADERS,
  HEADERS_FILE,
  pageHeaders,
} from "../../../../packages/cli/src/hub/headers";
import type { SetupEdit } from "../../../../packages/machine/src/setup";
import type { Dataset } from "../../dev/datasets";
import type { SETUP_TURNS } from "./words";

/** What becomes of the next request the page makes, and of its answer. */
export const FATES = [
  "slow",
  "lost",
  "never-sent",
  "doubled",
  "refused",
  "garbled",
] as const;

export type Fate = (typeof FATES)[number];

export const ROLES_PLAYED = ["owner", "member", "viewer"] as const;

/** What the fake hub shows, and to whom. */
export interface Scene {
  data: Dataset;
  docker: "late" | "none" | "there";
  role: (typeof ROLES_PLAYED)[number];
}

type Way = "read" | "write";

const HUB = path.join(import.meta.dir, "../../dev/fake-hub.ts");
const OUT = path.join(import.meta.dir, "../../out");
const HOST = "127.0.0.1";
const CALLBACK = "/api/auth/callback/github";
const DEPLOY = "/api/machines/edge-7/deploy";
const SLOW_MS = 4000;
const NO_BODY = new Set(["GET", "HEAD"]);
const THEIRS = ".tmux.conf";
const boundSchema = z.object({ port: z.number() });

const machinesSchema = z.object({
  machines: z.array(
    z.object({
      name: z.string(),
      storage: z
        .object({
          goes: z.array(z.object({ kind: z.string() })),
          list: z.string().nullable(),
        })
        .optional(),
    })
  ),
});

const shelfSchema = z.object({
  sets: z.array(
    z.object({
      id: z.string(),
      versions: z.array(z.object({ n: z.number() })),
    })
  ),
});

const setupsSchema = z.object({
  setups: z.array(
    z.object({
      id: z.string(),
      machines: z.array(z.object({ name: z.string() })),
    })
  ),
});

const TOOL = { id: "deno", kind: "tool" } as const;

const wholeSchema = z.object({
  agents: z.array(z.string()),
  files: z.array(
    z.object({ path: z.string(), runs: z.boolean(), text: z.string() })
  ),
  skills: z.array(z.string()),
  tools: z.array(z.string()),
});

const FAILED = {
  garbled: {
    body: "<html><body><h1>502 Bad Gateway</h1></body></html>",
    status: 502,
    type: "text/html",
  },
  refused: {
    body: JSON.stringify({ error: "The hub is restarting" }),
    status: 503,
    type: "application/json",
  },
} as const;

const startHub = async () => {
  const hub = Bun.spawn([process.execPath, HUB], {
    env: { ...process.env, FAKE_HUB_PORT: "0" },
    stderr: "inherit",
    stdout: "pipe",
  });

  process.once("exit", () => {
    hub.kill();
  });

  for await (const chunk of hub.stdout) {
    const url = /http:\/\/\S+/u.exec(new TextDecoder().decode(chunk))?.[0];

    if (url !== undefined) {
      return { hub, url };
    }
  }

  throw new Error("The fake hub did not start.");
};

const sendFile = async (
  { pathname }: URL,
  response: ServerResponse,
  headers: ReturnType<typeof pageHeaders>
) => {
  const file = Bun.file(
    path.join(OUT, pathname === "/" ? "index.html" : pathname)
  );

  if (await file.exists()) {
    response.writeHead(200, { ...headers, "content-type": file.type });
    response.end(await file.bytes());
  } else {
    response.writeHead(404, ANSWER_HEADERS).end();
  }
};

const sendOn = async (response: ServerResponse, from: Response) => {
  const location = from.headers.get("location");

  if (location !== null) {
    response.setHeader("location", location);
  }

  response.writeHead(from.status, {
    ...ANSWER_HEADERS,
    "content-type": from.headers.get("content-type") ?? "text/plain",
  });
  response.end(await from.bytes());
};

/**
 * A hub on this machine for one browser: the built page, and a fake hub of its own behind it. What
 * stands between the two decides the fate of an answer, who the page is signed in as, and what goes
 * wrong meanwhile.
 */
export const openStage = async () => {
  const headersOfPage = pageHeaders(
    await Bun.file(path.join(OUT, HEADERS_FILE)).text()
  );

  const { hub, url: hubUrl } = await startHub();
  const fates: Record<Way, Fate[]> = { read: [], write: [] };
  const scene: Scene = { data: "demo", docker: "there", role: "owner" };
  let isSignedIn = true;

  const cookieOf = (role: Scene["role"]) => {
    const cookies = [`devbox-data=${scene.data}`];

    if (role !== "owner") {
      cookies.push(`devbox-role=${role}`);
    }

    if (scene.docker !== "there") {
      cookies.push(`devbox-docker=${scene.docker}`);
    }

    return cookies.join("; ");
  };

  const ask = async (at: string, method: string) =>
    await fetch(`${hubUrl}${at}`, {
      method,
      headers: { cookie: cookieOf("owner") },
      redirect: "manual",
    });

  const tell = async (pathname: string, asked: z.core.util.JSONType) => {
    await fetch(`${hubUrl}${pathname}`, {
      body: JSON.stringify(asked),
      headers: {
        "content-type": "application/json",
        cookie: cookieOf("owner"),
        origin: hubUrl,
      },
      method: "POST",
    });
  };

  const said = async (at: string) => {
    const answered = await ask(at, "GET");
    const body: unknown = await answered.json();

    return body;
  };

  const put = async (
    pathname: string,
    asked: SetupEdit | z.core.util.JSONType
  ) => {
    await fetch(`${hubUrl}${pathname}`, {
      body: JSON.stringify(asked),
      headers: {
        "content-type": "application/json",
        cookie: cookieOf("owner"),
        origin: hubUrl,
      },
      method: "PUT",
    });
  };

  const pass = async (
    { headers, method = "GET" }: IncomingMessage,
    { origin, pathname, search }: URL,
    body: string | undefined
  ) =>
    await fetch(`${hubUrl}${pathname}${search}`, {
      body,
      method,
      headers: {
        origin,
        "content-type": headers["content-type"] ?? "text/plain",
        cookie: cookieOf(scene.role),
      },
      redirect: "manual",
    });

  const answer = async (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
    fate: Fate | undefined
  ) => {
    const isRead = NO_BODY.has(request.method ?? "GET");
    const body = isRead ? undefined : await text(request);

    if (fate === "slow") {
      await Bun.sleep(SLOW_MS);
    }

    if (fate === "doubled") {
      await pass(request, url, body);
    }

    const passed = await pass(request, url, body);

    if (url.pathname === "/api/logout" || url.pathname === CALLBACK) {
      isSignedIn = url.pathname === CALLBACK;
    }

    if (fate === "lost") {
      response.destroy();
    } else {
      await sendOn(response, passed);
    }
  };

  const server = createServer((request, response) => {
    const url = new URL(
      request.url ?? "/",
      `http://${request.headers.host ?? HOST}`
    );

    if (!url.pathname.startsWith("/api/")) {
      void sendFile(url, response, headersOfPage);

      return;
    }

    const way = NO_BODY.has(request.method ?? "GET") ? "read" : "write";
    const fate = fates[way].shift();

    if (fate === "never-sent") {
      response.destroy();
    } else if (fate === "refused" || fate === "garbled") {
      const { body, status, type } = FAILED[fate];

      response.writeHead(status, { ...ANSWER_HEADERS, "content-type": type });
      response.end(body);
    } else {
      answer(request, response, url, fate).catch(() => {
        response.destroy();
      });
    }
  });

  const { promise, resolve } = Promise.withResolvers<null>();

  server.listen(0, HOST, () => {
    resolve(null);
  });
  await promise;

  const { port } = boundSchema.parse(server.address());

  return {
    changeSetup: async (what: (typeof SETUP_TURNS)[number]) => {
      const { data } = setupsSchema.safeParse(await said("/api/setups"));

      const [setup] = (data?.setups ?? []).toSorted(
        (a, b) => b.machines.length - a.machines.length
      );

      if (setup === undefined) {
        return;
      }

      const at = `/api/setups/${setup.id}`;
      const [first] = setup.machines;

      if (what === "stops") {
        await ask(at, "DELETE");
      } else if (what === "leaves") {
        await put(at, { leave: first === undefined ? [] : [first.name] });
      } else {
        await put(at, what === "adds" ? { add: [TOOL] } : { drop: [TOOL] });
      }
    },
    clear: async () => {
      const answered = await ask("/api/machines", "GET");

      const { machines } = answered.ok
        ? machinesSchema.parse(await answered.json())
        : { machines: [] };

      const [full] = machines.flatMap(({ name, storage }) =>
        storage === undefined || storage.goes.length === 0
          ? []
          : [{ ...storage, name }]
      );

      if (full !== undefined) {
        await tell(`/api/machines/${full.name}/clean`, {
          act: "clear",
          lines: full.goes.map(({ kind }) => kind),
          list: full.list,
        });
      }
    },
    clearFates: () => {
      fates.read.length = 0;
      fates.write.length = 0;
    },
    close: async () => {
      server.closeAllConnections();
      server.close();
      hub.kill();
      await hub.exited;
    },
    deploy: async () => {
      await tell(DEPLOY, { project: "shop" });
    },
    endSession: async () => {
      isSignedIn = false;
      await ask("/api/logout", "POST");
    },
    isSignedIn: () => isSignedIn,
    remove: async (what: string) => {
      await ask(what, "DELETE");
    },
    saveDotfiles: async (set: string) => {
      const at = `/api/dotfiles/${set}`;
      const shelf = shelfSchema.safeParse(await said("/api/dotfiles"));

      const n = shelf.data?.sets.find(({ id }) => id === set)?.versions[0]?.n;

      if (n === undefined) {
        return;
      }

      const whole = wholeSchema.parse(await said(`${at}/${n}`));

      await put(at, {
        ...whole,
        files: [
          ...whole.files.filter(({ path: each }) => each !== THEIRS),
          { path: THEIRS, runs: false, text: `# version ${n + 1}\n` },
        ],
        from: n,
        what: "Somebody else was here",
      });
    },
    setFate: (way: Way, fate: Fate) => {
      fates[way].push(fate);
    },
    signIn: async () => {
      isSignedIn = true;
      await ask(CALLBACK, "GET");
    },
    url: `http://${HOST}:${port}`,
    scene,
  };
};

export type Stage = Awaited<ReturnType<typeof openStage>>;
