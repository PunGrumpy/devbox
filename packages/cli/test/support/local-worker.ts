import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Schema } from "effect";

import { readJson } from "./json.ts";

/** The root of this checkout. */
export const ROOT = path.resolve(import.meta.dir, "../../../..");

/** The compiled `devboxd`, which `bun run build` writes. */
export const DEVBOXD = path.join(ROOT, "packages/daemon/dist/devboxd");

/** The made-up login every local Worker of the smokes takes. */
export const HUB_TOKEN = "made-up-hub-token";

/** Prints `step` as an `ok` line when `ok`, and throws naming it otherwise. */
export const check = (ok: boolean, step: string, detail = "") => {
  if (!ok) {
    throw new Error(`${step} ${detail}`);
  }

  console.log(`ok  ${step}`);
};

/** Exits with a line that says to build first, unless `devboxd` and the page are built. */
export const exitUnlessBuilt = () => {
  if (!existsSync(DEVBOXD)) {
    console.error("Build devboxd first: bun run build");
    process.exit(1);
  }

  if (!existsSync(path.join(ROOT, "apps/hub/out/index.html"))) {
    console.error("Build the page first: bun run build");
    process.exit(1);
  }
};

/** The hub as a Worker in local workerd, started by `wrangler dev`. */
export interface LocalWorker {
  readonly ready: boolean;
  readonly state: string;
  readonly said: () => string;
  readonly stop: () => Promise<void>;
}

const quoted = (secrets: Readonly<Record<string, string>>) =>
  Object.entries(secrets)
    .map(([key, value]) => `${key}="${value}"\n`)
    .join("");

/**
 * Starts the Worker on `127.0.0.1:<port>` with `secrets`, keeping its Durable Object in a new
 * directory, and waits until it says it is ready or exits. `stop` ends it and removes the directory.
 */
export const startWorker = async (
  port: number,
  secrets: Readonly<Record<string, string>>
) => {
  const state = await mkdtemp(path.join(tmpdir(), "devbox-worker-"));
  const env = path.join(state, "secrets.env");
  await writeFile(env, quoted(secrets), { mode: 0o600 });

  const wrangler = Bun.spawn(
    [
      process.execPath,
      "x",
      "wrangler",
      "dev",
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--persist-to",
      state,
      "--env-file",
      env,
      "--show-interactive-dev-session=false",
    ],
    { cwd: ROOT, stdout: "pipe", stderr: "inherit" }
  );

  const started = Promise.withResolvers<boolean>();
  let said = "";

  void wrangler.stdout
    .pipeTo(
      new WritableStream({
        write: (chunk) => {
          said += new TextDecoder().decode(chunk);

          if (said.includes("Ready on")) {
            started.resolve(true);
          }
        },
      })
    )
    .finally(() => {
      started.resolve(false);
    });

  return {
    state,
    ready: await started.promise,
    said: () => said,
    stop: async () => {
      wrangler.kill();
      await wrangler.exited;
      await rm(state, { recursive: true, force: true });
    },
  } satisfies LocalWorker;
};

/** POSTs `body` as JSON to `pathname` on the hub at `base`. */
export const postJson = async (
  base: string,
  pathname: string,
  body: Readonly<Record<string, string | readonly string[]>>,
  cookie = ""
) =>
  await fetch(`${base}${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });

/** Logs in to the hub at `base` with `HUB_TOKEN`, and gives the cookie the page would keep. */
export const loggedInCookie = async (base: string) => {
  const login = await postJson(base, "/api/login", { token: HUB_TOKEN });

  return (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
};

/** A one-time join code for `name`, made through the page's enroll call. */
export const joinCode = async (base: string, cookie: string, name: string) => {
  const enroll = await postJson(base, "/api/enroll", { name }, cookie);
  check(enroll.status === 201, `the page enrolls ${name}`);

  return readJson(Schema.Struct({ code: Schema.String }), await enroll.text())
    .code;
};
