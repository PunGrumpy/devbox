import { afterEach, beforeAll } from "bun:test";

import { z } from "zod";

import { forgetDrafts } from "@/lib/dotfiles-forget";
import type { Role } from "@/lib/roles";

import { dotfilesRoute, takeDotfiles } from "../../dev/dotfiles";
import { setUp } from "./copying";
import { livePage, machine } from "./live-page";
import type { Asked } from "./live-page";
import { settle, step } from "./step";
import { typeIn } from "./type-in";

export const WORK = "4a1f0c9e27b3";
export const SERVERS = "c07d5be18f42";

const NativeRequest = Request;

const PATH = "/api/dotfiles";

const REPLY = { body: "", status: 200 };

type Reply = typeof REPLY;

/** A skill that a machine of the fleet has and no set does. */
export const IDEA = "example-labs/skills@review-code";

const FLEET = [
  setUp("box-1", { skills: [IDEA] }),
  machine("cloud-2"),
  machine("desktop"),
];

const shelfSchema = z.object({
  sets: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      versions: z.array(z.object({ n: z.number(), what: z.string() })),
    })
  ),
});

const wholeSchema = z.object({
  agents: z.array(z.string()),
  files: z.array(
    z.object({ path: z.string(), runs: z.boolean(), text: z.string() })
  ),
  name: z.string(),
  skills: z.array(z.string()),
  tools: z.array(z.string()),
});

const sentSchema = z.object({
  files: z.array(
    z.object({
      path: z.string(),
      sha256: z.string().optional(),
      text: z.string().optional(),
    })
  ),
  from: z.number().optional(),
  name: z.string().optional(),
  notSecret: z
    .array(z.object({ line: z.number(), path: z.string() }))
    .optional(),
  skills: z.array(z.string()),
  what: z.string(),
});

const main = () => document.querySelector("main");

const isCalled = (label: string) => (field: HTMLInputElement) =>
  field.getAttribute("aria-label") === label ||
  [...(field.labels ?? [])].some(({ textContent }) => textContent === label);

/** Says `error` with `status`, as the hub does. */
export const refusal = (status: number, error: string) =>
  ({ status, body: JSON.stringify({ error }) }) satisfies Reply;

/**
 * The page of dotfiles in a window, before the fake hub's own keeping of them. `cookie` picks what
 * the hub has, and `instead` answers in its place.
 */
export const dotfilesPage = (cookie = "devbox-data=yours") => {
  let held = cookie;
  let asked: Asked[] = [];
  let instead: ((asked: Asked) => Reply | null) | null = null;
  let record: readonly object[] = [];

  const ask = async (method: string, at: string, body?: string) => {
    const request = new NativeRequest(`https://hub.example.com${at}`, {
      body: body === "" ? undefined : body,
      headers: { cookie: held },
      method,
    });

    const parts = at.slice(PATH.length + 1).split("/");

    const response =
      parts[0] === "take"
        ? await takeDotfiles(request)
        : await dotfilesRoute(request, ...parts.filter((part) => part !== ""));

    return {
      body: await response.text(),
      status: response.status,
    } satisfies Reply;
  };

  const kept = async (id: string) => {
    const { body } = await ask("GET", PATH);
    const { sets } = shelfSchema.parse(JSON.parse(body));

    return sets.find((set) => set.id === id);
  };

  const wholeOf = async (id: string, n: number) => {
    const { body } = await ask("GET", `${PATH}/${id}/${n}`);

    return wholeSchema.parse(JSON.parse(body));
  };

  const { leave, show } = livePage(1440, 900, async (path, sent) => {
    if (path === "/api/record") {
      return {
        body: JSON.stringify({ next: null, rows: record }),
        status: 200,
      };
    }

    if (!path.startsWith(PATH)) {
      return null;
    }

    asked.push(sent);

    return instead?.(sent) ?? (await ask(sent.method, path, sent.body));
  });

  beforeAll(async () => {
    await ask("GET", PATH);
  });

  afterEach(async () => {
    await leave();
    forgetDrafts(null);
    held = cookie;
    asked = [];
    instead = null;
    record = [];
  });

  const open = async (address: string, role: Role = "owner") => {
    await show(address, FLEET, [], "signed-in", role);
    await settle();
  };

  const find = (name: string) =>
    [...(main()?.querySelectorAll<HTMLElement>("button, a") ?? [])].filter(
      (each) =>
        (each.getAttribute("aria-label") ?? each.textContent).trim() === name
    );

  return {
    find,
    kept,
    leave,
    main,
    open,
    asked: () => asked,
    follow: async (role?: Role) => {
      await open(location.hash, role);
    },
    hubHas: (cookies: string) => {
      held = cookies;
    },
    instead: (answers: ((asked: Asked) => Reply | null) | null) => {
      instead = answers;
    },
    press: async (name: string, at = -1) => {
      const button = find(name).at(at);

      if (button === undefined) {
        throw new Error(`no ${name} to press`);
      }

      await step(() => {
        button.click();
      });
      await settle();
    },
    said: () => main()?.textContent ?? "",
    saves: () =>
      asked
        .flatMap(({ body, method }) =>
          method === "PUT" || method === "POST"
            ? [sentSchema.safeParse(JSON.parse(body === "" ? "{}" : body))]
            : []
        )
        .flatMap(({ data }) => (data === undefined ? [] : [data])),
    saveAs: async (id: string, path: string, text: string, what = "Theirs") => {
      const row = await kept(id);
      const n = row?.versions[0]?.n ?? 0;
      const whole = await wholeOf(id, n);

      const { status } = await ask(
        "PUT",
        `${PATH}/${id}`,
        JSON.stringify({
          ...whole,
          what,
          files: [
            ...whole.files.filter((file) => file.path !== path),
            { path, text, runs: false },
          ],
          from: n,
        })
      );

      return status;
    },
    take: async (code: string, name: string) =>
      await ask(
        "POST",
        `${PATH}/take`,
        JSON.stringify({ code, machine: name })
      ),
    text: async (id: string, n: number, path: string) => {
      const { files } = await wholeOf(id, n);

      return files.find((file) => file.path === path)?.text;
    },
    type: async (label: string, text: string, at = 0) => {
      const fields = main()?.querySelectorAll<HTMLInputElement>("input") ?? [];
      const field = [...fields].filter(isCalled(label)).at(at);

      await step(() => {
        typeIn(field, text);
      });
      await settle();
    },
    write: async (text: string) => {
      const field = main()?.querySelector("textarea");

      await step(() => {
        if (field instanceof HTMLTextAreaElement) {
          field.value = text;
          field.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
    },
    wrote: (rows: readonly object[]) => {
      record = rows;
    },
  };
};
