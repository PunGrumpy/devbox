import { z } from "zod";

import { clearPart, roomPart, storagePart } from "@/components/storage-part";
import type { Machine, Storage } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import { livePage } from "./live-page";
import type { Asked } from "./live-page";
import { settle, step } from "./step";
import { LINES, LIST, storage, storing } from "./storage";

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_REFUSED = 412;

// WARNING: only the first page of a file would show it on its way.
await Promise.all([clearPart.ask(), roomPart.ask(), storagePart.ask()]);

/** The run every machine here takes a clear as, later than any other. */
export const RUN = "20991229T100000000Z-abc123";

/** What a machine says that looked again since the list it was sent. */
export const OLD = "It has looked again since, so nothing went.";

const PATH = /^\/api\/machines\/(?<name>[^/]+)\/(?<what>clean|log)$/u;

const askSchema = z.object({
  act: z.string(),
  from: z.number().optional(),
  lines: z.array(z.union([z.string(), z.number()])).optional(),
  list: z.string().optional(),
});

const said = (status: number, body: z.core.util.JSONType) => ({
  body: JSON.stringify(body),
  status,
});

const storageHub = () => {
  const cleared: { ask: z.infer<typeof askSchema>; name: string }[] = [];
  const ends = new Set<string>();
  const fails = new Set<string>();
  const looked: string[] = [];
  const refuses = new Set<string>();

  const logOf = (name: string) => {
    const hasFailed = fails.has(name);
    const isOver = ends.has(name) || hasFailed;
    const code = hasFailed ? 1 : 0;
    const status = hasFailed ? "failed" : "ok";

    return {
      code: isOver ? code : null,
      endedAt: isOver ? "2026-12-29T10:01:00Z" : null,
      from: 0,
      lines: ["clean: worktrees 2 of 3"],
      live: null,
      more: false,
      next: 24,
      status: isOver ? status : "running",
    };
  };

  const answers = async (path: string, { body }: Asked) => {
    await Promise.resolve();

    const { name = "", what } = PATH.exec(path)?.groups ?? {};

    if (what === "log") {
      return said(HTTP_OK, logOf(name));
    }

    if (what === undefined) {
      return null;
    }

    const ask = askSchema.parse(JSON.parse(body));

    if (ask.act === "list") {
      return said(HTTP_OK, {
        at: storage().at,
        lines: LINES,
        list: LIST,
        next: null,
        total: LINES.length,
      });
    }

    if (ask.act === "look") {
      looked.push(name);

      return said(HTTP_ACCEPTED, { looking: true });
    }

    cleared.push({ ask, name });

    return refuses.has(name)
      ? said(HTTP_REFUSED, { error: OLD })
      : said(HTTP_ACCEPTED, { run: RUN });
  };

  const forget = () => {
    cleared.length = 0;
    ends.clear();
    fails.clear();
    looked.length = 0;
    refuses.clear();
  };

  return { answers, cleared, ends, fails, forget, looked, refuses };
};

const main = () => document.querySelector("main");

const buttons = (scope: ParentNode | null = main()) => [
  ...(scope?.querySelectorAll("button") ?? []),
];

const press = async (target: HTMLElement | undefined) => {
  if (target === undefined) {
    throw new Error("there is nothing to press");
  }

  await step(() => {
    target.click();
  });
  await settle();
};

/**
 * The whole page in a wide window, on a hub whose machines say what they can clear and take a clear:
 * each in `cleared`, and each look in `looked`. One in `refuses` takes nothing. A clear is over for
 * one in `ends`, stopped for one in `fails`, and goes on for any other.
 */
export const storagePage = () => {
  const hub = storageHub();
  const { leave, show } = livePage(1440, 900, hub.answers);

  const open = async (
    machines: readonly Machine[],
    { at = "#/storage", role = "owner" }: { at?: string; role?: Role } = {}
  ) => {
    await show(at, machines, [], "signed-in", role);
    await settle();
  };

  return {
    ...hub,
    buttons,
    leave,
    main,
    open,
    press,
    named: (name: string, scope: ParentNode | null = main()) =>
      buttons(scope).find(({ textContent }) => textContent === name),
    text: () => main()?.textContent ?? "",
  };
};

// WARNING: the page keeps what it asked of a machine by its name, so no two tests may share one.
let made = 0;

/** A machine no other test has asked of, that said `held` of its storage, changed by `over`. */
export const fresh = (
  held: Partial<Storage> = {},
  over: Partial<Machine> = {}
) => {
  made += 1;

  return storing(`node-${made}`, held, over);
};
