import { describe, expect, test } from "bun:test";

import { z } from "zod";

import type { FetchLike } from "@/lib/auth";
import {
  DEVBOX_ID,
  requestCode,
  requestRemove,
  requestSave,
  requestShelf,
  requestVersion,
} from "@/lib/dotfiles";
import type { Saving, SetRow } from "@/lib/dotfiles";
import { jsonIn } from "@/lib/ops";

import { DATASETS } from "../dev/datasets";
import type { Dataset } from "../dev/datasets";
import { dotfilesRoute } from "../dev/dotfiles";

const bodyOf = (init?: RequestInit) => z.string().catch("").parse(init?.body);

const textsIn = (body = "") =>
  z
    .string()
    .transform(jsonIn)
    .pipe(
      z.object({
        files: z.array(
          z.object({ path: z.string(), text: z.string().optional() })
        ),
      })
    )
    .parse(body)
    .files.flatMap(({ path, text }) => (text === undefined ? [] : [path]));

const hubOf = (dataset: Dataset) => {
  const sent: string[] = [];

  const request: FetchLike = async (input, init) => {
    const { pathname } = new URL(input, "http://127.0.0.1");

    const asked = new Request(`http://127.0.0.1${pathname}`, {
      ...init,
      headers: { cookie: `devbox-data=${dataset}` },
    });

    sent.push(bodyOf(init));

    return await dotfilesRoute(asked, ...pathname.split("/").slice(3));
  };

  return { request, sent };
};

const shelfOf = async (request: FetchLike) => {
  const answer = await requestShelf(request);

  return answer.ok ? answer.value.sets : [];
};

const ownOf = async (request: FetchLike) => {
  const sets = await shelfOf(request);
  const own = sets.find(({ kind }) => kind === "own");

  if (own === undefined) {
    throw new Error("the made-up hub has no set");
  }

  return own;
};

const savingOf = async (
  { id, name, versions: [{ n }] }: SetRow,
  request: FetchLike
) => {
  const whole = await requestVersion(id, n, request);

  if (!whole.ok) {
    throw new Error(whole.message);
  }

  const { agents, files, skills, tools } = whole.value;

  return {
    name,
    from: { id, n },
    had: files,
    notSecret: [],
    set: { agents, files, skills, tools },
    what: "",
  } satisfies Saving;
};

const withLine = (saving: Saving, line: string) =>
  ({
    ...saving,
    set: {
      ...saving.set,
      files: saving.set.files.map((file) =>
        file.path === ".zshrc"
          ? { ...file, text: `${file.text}${line}\n` }
          : file
      ),
    },
  }) satisfies Saving;

describe("the sets of a hub", () => {
  test.each(DATASETS.map((dataset) => [dataset] as const))(
    "are all read, dataset %s",
    async (dataset) => {
      const { request } = hubOf(dataset);
      const sets = await shelfOf(request);

      const read = await Promise.all(
        sets.map(
          async ({ id, versions: [{ n }] }) =>
            await requestVersion(id, n, request)
        )
      );

      expect(sets.at(-1)?.id).toBe(DEVBOX_ID);
      expect(read.filter(({ ok }) => !ok)).toEqual([]);
    }
  );

  test("take a save, which sends only what changed", async () => {
    const { request, sent } = hubOf("yours");
    const set = await ownOf(request);
    const saving = await savingOf(set, request);
    const saved = await requestSave(withLine(saving, "alias a='b'"), request);

    expect(saved).toMatchObject({
      ok: true,
      value: { kind: "saved", version: { n: set.versions[0].n + 1 } },
    });
    expect(textsIn(sent.at(-1))).toEqual([".zshrc"]);
  });

  test("say who saved first", async () => {
    const { request } = hubOf("demo");
    const saving = await savingOf(await ownOf(request), request);
    await requestSave(withLine(saving, "alias a='b'"), request);
    const second = await requestSave(withLine(saving, "alias c='d'"), request);

    expect(second).toMatchObject({
      ok: true,
      value: {
        kind: "newer",
        newest: { by: "made-up-user", n: saving.from.n + 1 },
      },
    });
  });

  test("ask about a line, and refuse a key", async () => {
    const { request } = hubOf("worst");
    const saving = await savingOf(await ownOf(request), request);
    const line = "export API_TOKEN=made-up-words";
    const asked = await requestSave(withLine(saving, line), request);
    const key = `export GH=${["ghp", "A1b2C3d4".repeat(4)].join("_")}`;
    const refused = await requestSave(withLine(saving, key), request);

    expect(asked).toMatchObject({ ok: true, value: { kind: "secrets" } });
    expect(refused).toMatchObject({ ok: true, value: { kind: "troubles" } });
    expect(JSON.stringify([asked, refused])).not.toContain("made-up-words");
  });

  test("give a code, and are gone once removed", async () => {
    const { request } = hubOf("many");
    const set = await ownOf(request);
    const code = await requestCode(set.id, set.versions[0].n, request);
    const removed = await requestRemove(set, request);
    const again = await requestRemove(set, request);

    expect(code).toMatchObject({ ok: true, value: { n: set.versions[0].n } });
    expect(removed).toEqual({ ok: true, value: set.id });
    expect(again).toMatchObject({
      message: "This hub has no dotfiles with that id.",
      ok: false,
    });
  });

  test("send every file again to a hub that lost one", async () => {
    const { request } = hubOf("yours");
    const saving = await savingOf(await ownOf(request), request);
    const bodies: string[] = [];

    const forgetful: FetchLike = async (input, init) => {
      const body = bodyOf(init);
      bodies.push(body);

      return body.includes('"sha256"')
        ? Response.json({ error: "The hub no longer has it" }, { status: 409 })
        : await request(input, init);
    };

    const saved = await requestSave(
      withLine(saving, "alias again='true'"),
      forgetful
    );

    expect(bodies).toHaveLength(2);
    expect(saved).toMatchObject({ ok: true, value: { kind: "saved" } });
  });
});
