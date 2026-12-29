import path from "node:path";

import { hashOf, manifestOf } from "@devbox/machine/dotfiles.ts";
import type { DotSet } from "@devbox/machine/dotfiles.ts";
import { Effect, Schema } from "effect";

import { freePort } from "../../src/machine/proxy.ts";
import { dotFile, dotSet, MADE_UP_KEY } from "./dotfiles.ts";
import { signedInCookie } from "./github.ts";
import { readJson } from "./json.ts";
import { check, startWorker } from "./local-worker.ts";

const SETS = "/api/dotfiles";
const MARK = "made-up-words-of-a-file";
const LONG_FILES = 4;
const LONG_BYTES = 250 * 1024;
const STORE_KEY = "made-up-store-key-0123456789-abcdef";

const Saved = Schema.Struct({
  id: Schema.String,
  version: Schema.Struct({ hash: Schema.String, n: Schema.Number }),
});

const Coded = Schema.Struct({ code: Schema.String });

const Given = Schema.Struct({
  hash: Schema.String,
  hub: Schema.String,
  files: Schema.Array(
    Schema.Struct({ path: Schema.String, text: Schema.String })
  ),
});

const asking =
  (base: string, cookie = "") =>
  async (method: string, below: string, body?: string) => {
    const reply = await fetch(`${base}${SETS}${below}`, {
      method,
      body,
      headers: { "content-type": "application/json", cookie },
    });

    return { status: reply.status, text: await reply.text() };
  };

const saveOf = (set: DotSet, name: string) =>
  JSON.stringify({ ...set, name, what: "" });

/** Asks a hub that has no key to seal with, which keeps no dotfiles and says what to set. */
export const refuseDotfiles = async (base: string, cookie: string) => {
  const ask = asking(base, cookie);
  const listed = await ask("GET", "");
  const saving = await ask("POST", "", saveOf(dotSet(), "Everyday"));

  check(
    listed.status === 200 && listed.text.includes('"canSave":false'),
    "the page learns that a hub without HUB_STORE_KEY keeps no dotfiles"
  );
  check(
    saving.status === 503 && saving.text.includes("HUB_STORE_KEY"),
    "saving dotfiles without HUB_STORE_KEY answers 503 naming it"
  );
};

const LONG_SET = dotSet([
  dotFile(".zshrc", `# ${MARK}\n`),
  ...Array.from({ length: LONG_FILES }, (_, i) =>
    dotFile(`.config/made-up/${i}`, `${i}"\n`.repeat(LONG_BYTES / 3))
  ),
]);

const keepsNoText = async (state: string) => {
  const files = [
    ...new Bun.Glob("v3/do/**/*.sqlite*").scanSync({ cwd: state }),
  ];

  const held = await Promise.all(
    files.map(async (file) => await Bun.file(path.join(state, file)).text())
  );

  return (
    held.some((text) => text.includes("dotfiles_file")) &&
    !held.some((text) => text.includes(MARK))
  );
};

const hashFor = async (set: DotSet) => await hashOf(await manifestOf(set));

const drive = async (base: string) => {
  const ask = asking(base, await signedInCookie(base));
  const added = await ask("POST", "", saveOf(LONG_SET, "Everyday"));
  const { id, version } = readJson(Saved, added.text);

  check(
    added.status === 201 && version.hash === (await hashFor(LONG_SET)),
    "an owner saves 1 MB of dotfiles, under the hash of what they say"
  );

  const withKey = dotSet([dotFile(".zshrc", `export A=${MADE_UP_KEY}\n`)]);
  const refused = await ask("POST", "", saveOf(withKey, "Another"));

  check(
    refused.status === 422 && !refused.text.includes(MADE_UP_KEY),
    "a file with a key is refused, and the answer does not repeat it"
  );

  const [, ...kept] = LONG_SET.files;
  const more = dotFile(".tmux.conf");
  const changed = dotSet([...kept, more]);
  const { files } = await manifestOf(dotSet(kept));

  const save = JSON.stringify({
    ...dotSet(),
    from: 1,
    what: "second",
    files: [...files.map(({ bytes: _bytes, ...file }) => file), { ...more }],
  });

  const second = await ask("PUT", `/${id}`, save);
  const stale = await ask("PUT", `/${id}`, save);

  check(
    second.status === 200 &&
      readJson(Saved, second.text).version.hash === (await hashFor(changed)),
    "a change sends no more of a file it keeps than its hash"
  );
  check(stale.status === 409, "a change to an older version is refused");

  const coded = await ask("POST", `/${id}/2/code`);
  const { code } = readJson(Coded, coded.text);
  const machine = asking(base);
  const body = JSON.stringify({ code, machine: "edge-7" });
  const taken = await machine("POST", "/take", body);
  const given = readJson(Given, taken.text);
  const again = await machine("POST", "/take", body);

  check(
    given.hash === (await hashFor(changed)) &&
      given.files.length === changed.files.length,
    "a machine takes them with a code, and needs no sign-in"
  );
  check(again.status === 403, "the code is spent after one use");

  const removed = await ask("DELETE", `/${id}`);
  const gone = await ask("GET", `/${id}/2`);

  check(removed.status === 200 && gone.status === 404, "an owner removes them");

  return code;
};

/**
 * Saves dotfiles on a Worker that has a key to seal with, changes them, and takes them with a
 * one-time code as a machine does.
 */
export const driveDotfiles = async (secrets: { readonly HUB_KEY: string }) => {
  const port = await Effect.runPromise(freePort);

  const worker = await startWorker(port, {
    ...secrets,
    HUB_STORE_KEY: STORE_KEY,
  });

  try {
    check(worker.ready, "wrangler dev starts a Worker with HUB_STORE_KEY");
    const code = await drive(`http://127.0.0.1:${port}`);

    check(
      await keepsNoText(worker.state),
      "the Durable Object keeps no word of a file unsealed"
    );
    check(
      ![MARK, code, MADE_UP_KEY, STORE_KEY].some((secret) =>
        worker.said().includes(secret)
      ),
      "wrangler dev never says a file, a code or the store key"
    );
  } finally {
    await worker.stop();
  }
};
