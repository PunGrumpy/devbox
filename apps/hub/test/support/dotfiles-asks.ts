import { z } from "zod";

const jsonSchema = z.json();

type Json = z.infer<typeof jsonSchema>;

type Body = Readonly<Record<string, Json>>;

/** Sends one request to a hub, as an owner. */
export type Asking = (
  method: string,
  path: string,
  body?: Body
) => Promise<{ readonly body: string; readonly status: number }>;

const SETS = "/api/dotfiles";

const file = (path: string, text: string, runs = false) => ({
  path,
  runs,
  text,
});

const FIRST = [
  file(".zshrc", "alias gs='git status'\nexport A_TOKEN=old-made-up\n"),
  file(".local/bin/to-main", "#!/bin/sh\ngit switch main\n", true),
];

const save = (given: Body = {}) => ({
  agents: [],
  files: FIRST,
  skills: [],
  tools: [],
  what: "",
  ...given,
});

const NOT_SECRET = { notSecret: [{ line: 2, path: ".zshrc" }] };
const KNOWN = "a".repeat(64);
const GONE = "0123456789ab";

const REFUSED: readonly Body[] = [
  save(),
  save({ name: "" }),
  save({ name: "Two\nlines" }),
  save({ name: "Servers", what: "x".repeat(201) }),
  save({ name: "Servers", files: [file("../outside", "x")] }),
  save({ name: "Servers", files: [file(".ssh/config", "x")] }),
  save({ name: "Servers", files: [file(".zshrc", "\0")] }),
  save({ name: "Servers", files: [file(".a", "x"), file(".A", "x")] }),
  save({ name: "Servers", agents: ["clippy"] }),
  save({ name: "Servers", tools: ["made-up"] }),
  save({ name: "Servers", skills: ["not-a-ref"] }),
  save({ name: "Servers" }),
  save({ name: "devbox", files: [] }),
  save({
    name: "Servers",
    files: [{ path: ".zshrc", runs: false, sha256: KNOWN }],
  }),
  save({ name: "Servers", files: [{ path: ".zshrc", runs: false }] }),
];

const MADE = /"(?<field>id|at|by|code|expiresAt|hub)":"(?!devbox")[^"]+"/gu;

const SAVER = /saved\. \S+ saved/u;

const said = (body: string) =>
  jsonSchema.parse(
    JSON.parse(
      body
        .replaceAll(MADE, '"$<field>":"made"')
        .replace(SAVER, "saved. Somebody saved")
    )
  );

const fieldOf = (body: string, name: string) =>
  new RegExp(`"${name}":"(?<value>[^"]+)"`, "u").exec(body)?.groups?.value ??
  "";

/**
 * Makes a set, changes it, takes it with a code and removes it, and asks for what a hub refuses. It
 * says what `ask` answered to each, without the ids, codes, times and names that differ between hubs.
 */
export const askForDotfiles = async (ask: Asking) => {
  const told: { readonly body: Json; readonly status: number }[] = [];

  const asked = async (method: string, path: string, body?: Body) => {
    const reply = await ask(method, path, body);
    told.push({ body: said(reply.body), status: reply.status });

    return reply.body;
  };

  const refused = async (rest: readonly Body[]): Promise<void> => {
    const [body, ...more] = rest;

    if (body !== undefined) {
      await asked("POST", SETS, body);
      await refused(more);
    }
  };

  await refused(REFUSED);

  const id = fieldOf(
    await asked("POST", SETS, save({ name: "Everyday", ...NOT_SECRET })),
    "id"
  );

  const at = `${SETS}/${id}`;
  await asked("POST", SETS, save({ name: "EVERYDAY", ...NOT_SECRET }));
  await asked("PUT", at, save({ from: 1, name: "Mine" }));

  const [zshrc, ...others] = FIRST;

  await asked("PUT", at, {
    ...save({ from: 1, tools: ["go"], what: "Go" }),
    files: [{ ...zshrc, text: `${zshrc?.text}# more\n` }, ...others],
  });
  await asked("PUT", at, save({ from: 1 }));
  await asked("PUT", at, save({ from: 3 }));
  await asked("PUT", at, save());
  await asked("GET", `${at}/1`);
  await asked("GET", `${at}/2`);
  await asked("GET", `${at}/3`);
  await asked("GET", `${at}/x`);
  await asked("GET", `${SETS}/${GONE}/1`);
  await asked("PUT", `${SETS}/${GONE}`, save({ from: 1 }));
  await asked("DELETE", `${SETS}/${GONE}`);
  await asked("PUT", `${SETS}/devbox`, save({ from: 1 }));
  await asked("DELETE", `${SETS}/devbox`);
  await asked("POST", `${at}/3/code`);

  const code = fieldOf(await asked("POST", `${at}/2/code`), "code");
  await asked("POST", `${SETS}/take`, {});
  await asked("POST", `${SETS}/take`, { code });
  await asked("POST", `${SETS}/take`, { code });

  const late = fieldOf(await asked("POST", `${at}/2/code`), "code");
  await asked("GET", SETS);
  await asked("DELETE", at);
  await asked("POST", `${SETS}/take`, { code: late });
  await asked("GET", SETS);
  await asked("PATCH", SETS);
  await asked("GET", at);
  await asked("POST", `${at}/1`);
  await asked("GET", `${at}/1/code`);

  return told;
};
