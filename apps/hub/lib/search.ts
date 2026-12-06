import {
  groupByOs,
  isOnline,
  STATE_LABEL,
  stateLabel,
  STATES,
  t3Sentence,
} from "@/lib/machines";
import type { Machine, MachineState } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";

export interface Part {
  at: number;
  hit: boolean;
  text: string;
}

const wordsOf = (query: string) =>
  query
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word !== "");

const atWordStart = (text: string, index: number) =>
  index === 0 || !/[\p{L}\p{N}]/u.test(text.charAt(index - 1));

const runOf = (lower: string, word: string) => {
  let first = -1;

  for (
    let index = lower.indexOf(word);
    index !== -1;
    index = lower.indexOf(word, index + 1)
  ) {
    if (atWordStart(lower, index)) {
      return index;
    }

    first = first === -1 ? index : first;
  }

  return first;
};

/**
 * Splits `text` around the one run each word of `query` matched, whatever the case: the first
 * that starts a word, or else the first anywhere. Runs that touch or overlap read as one.
 */
export const mark = (text: string, query: string) => {
  const lower = text.toLowerCase();

  const runs = wordsOf(query)
    .flatMap((word) => {
      const start = runOf(lower, word);

      return start === -1 ? [] : [{ end: start + word.length, start }];
    })
    .toSorted((a, b) => a.start - b.start);

  const joined: { end: number; start: number }[] = [];

  for (const run of runs) {
    const last = joined.at(-1);

    if (last !== undefined && run.start <= last.end) {
      last.end = Math.max(last.end, run.end);
    } else {
      joined.push({ ...run });
    }
  }

  const parts: Part[] = [];
  let at = 0;

  for (const { end, start } of joined) {
    if (start > at) {
      parts.push({ at, hit: false, text: text.slice(at, start) });
    }

    parts.push({ at: start, hit: true, text: text.slice(start, end) });
    at = end;
  }

  if (at < text.length || parts.length === 0) {
    parts.push({ at, hit: false, text: text.slice(at) });
  }

  return parts;
};

export const anchorOf = (name: string) => `machine-${name}`;

const PAGES_KEY = "devbox-pages";

const STATE_EXCERPT = {
  offline: "Machines the tailnet does not reach.",
  online: "Machines online where no T3 Code answers.",
  t3: "Machines where T3 Code answers.",
} satisfies Record<MachineState, string>;

const STATE_KEYWORDS = {
  offline: [],
  online: ["online"],
  t3: ["online"],
} satisfies Record<MachineState, readonly string[]>;

const PAGES = [
  {
    excerpt: "What needs you, and the fleet over the last day.",
    keywords: ["home", "attention", "dashboard"],
    title: "Overview",
    to: { kind: "overview" },
  },
  {
    excerpt: "Every machine the hub knows.",
    keywords: ["fleet", "list", "servers"],
    title: "Machines",
    to: { kind: "machines", state: null },
  },
  ...STATES.map((state) => ({
    excerpt: STATE_EXCERPT[state],
    keywords: ["state", "filter", ...STATE_KEYWORDS[state]],
    title: STATE_LABEL[state],
    to: { kind: "machines", state } satisfies Route,
  })),
  {
    excerpt: "Which coding agents run where, and which one waits for you.",
    keywords: ["waiting", "blocked", "sessions", "rex", "working"],
    title: "Agents",
    to: { kind: "agents", machine: null },
  },
  {
    excerpt: "The newest runs each machine reports, by day.",
    keywords: ["runs", "log", "history", "failed", "running"],
    title: "Activity",
    to: { kind: "activity", machine: null, status: "all" },
  },
  {
    excerpt: "The machine list as JSON, for agents and scripts.",
    keywords: ["json", "scripts"],
    title: "API",
    to: { kind: "api" },
  },
  {
    excerpt: "The Cloudflare account that publishes machines.",
    keywords: ["cloudflare", "account", "token"],
    title: "Settings",
    to: { kind: "settings" },
  },
] satisfies readonly {
  excerpt: string;
  keywords: readonly string[];
  title: string;
  to: Route;
}[];

const describe = (machine: Machine, now: number) => {
  const sentence = `${t3Sentence(machine, now)}.`;

  return machine.tailscale === null
    ? sentence
    : `${sentence} ${machine.tailscale.dns} at ${machine.tailscale.ip}.`;
};

const holds = (machine: Machine, excerpt: string, words: readonly string[]) => {
  const text = [
    machine.name,
    excerpt,
    machine.kind,
    machine.tailscale?.os ?? "",
    stateLabel(machine),
    isOnline(machine.state) ? "online" : "",
    machine.t3?.label ?? "",
  ]
    .join(" ")
    .toLowerCase();

  return words.every((word) => text.includes(word));
};

interface Group {
  hits: { excerpt: Part[]; title: Part[]; to: Route }[];
  key: string;
  label: string;
}

export const search = (
  machines: readonly Machine[],
  query: string,
  now: number
) => {
  const words = wordsOf(query);

  if (words.length === 0) {
    return { count: 0, groups: [] };
  }

  const found = machines.filter((machine) =>
    holds(machine, describe(machine, now), words)
  );

  const pages = PAGES.filter(({ keywords, title }) =>
    words.every(
      (word) =>
        title.toLowerCase().includes(word) ||
        keywords.some((keyword) => keyword.startsWith(word))
    )
  );

  const groups: Group[] = [
    ...groupByOs(found).map(({ key, label, machines: members }) => ({
      hits: members.map((member) => ({
        excerpt: mark(describe(member, now), query),
        title: mark(member.name, query),
        to: {
          kind: "machine",
          name: member.name,
          tab: "overview",
        } satisfies Route,
      })),
      key,
      label,
    })),
    ...(pages.length === 0
      ? []
      : [
          {
            hits: pages.map(({ excerpt, title, to }) => ({
              excerpt: mark(excerpt, ""),
              title: mark(title, query),
              to,
            })),
            key: PAGES_KEY,
            label: "Pages",
          },
        ]),
  ];

  const order = groups.flatMap(({ hits }) => hits);

  return {
    count: order.length,
    groups: groups.map(({ hits, key, label }) => ({
      hits: hits.map((hit) => ({
        ...hit,
        index: order.indexOf(hit),
        key: hrefOf(hit.to),
      })),
      key,
      label,
    })),
  };
};
