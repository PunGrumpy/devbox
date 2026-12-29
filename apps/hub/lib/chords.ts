import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";

const PAGES = {
  a: { kind: "agents", machine: null },
  b: { kind: "backups" },
  d: { kind: "domains" },
  e: { kind: "databases" },
  f: { kind: "dotfiles" },
  h: { kind: "overview" },
  i: { kind: "marketplace" },
  l: { kind: "look" },
  m: { kind: "machines", state: null },
  n: { kind: "provision" },
  o: { kind: "storage" },
  p: { kind: "projects" },
  r: { kind: "releases" },
  s: { kind: "settings", section: "profile" },
  t: { kind: "topology" },
  u: { kind: "setups" },
  v: { kind: "activity", show: "all" },
} satisfies Record<string, Route>;

/** The key that folds the sidebar away and brings it back, on its own. */
export const FOLD_KEY = "[";

const LEAD = "g";

const WAIT_MS = 1500;

const NOT_LATIN = /^[^\p{ASCII}\p{Script=Latin}]$/u;

const MARKS = new Map([
  ["BracketLeft", FOLD_KEY],
  ["Slash", "/"],
]);

/**
 * The key a shortcut goes by, in lower case: the character the layout writes, or on a layout with
 * no Latin letters, such as Thai, the one a US keyboard has in that place.
 */
export const keyOf = ({ code, key }: Pick<KeyboardEvent, "code" | "key">) =>
  NOT_LATIN.test(key)
    ? (MARKS.get(code) ?? code.replace("Key", "").toLowerCase())
    : key.toLowerCase();

/** Whether `event` is Ctrl+K, or Command and K, which opens search from anywhere. */
export const isSearchChord = (event: KeyboardEvent) =>
  (event.metaKey || event.ctrlKey) && keyOf(event) === "k";

const isPageKey = (key: string): key is keyof typeof PAGES =>
  Object.hasOwn(PAGES, key);

/** When G was pressed, while it still waits for its second key. */
export type Chord = number | null;

/**
 * What a key does to a chord: G starts one, and a page's key within a second and a half of it
 * opens that page. Any other key, or the same one too late, ends the chord and opens nothing.
 */
export const chordStep = (chord: Chord, pressed: string, at: number) => {
  const key = pressed.toLowerCase();

  if (chord !== null && at - chord <= WAIT_MS && isPageKey(key)) {
    return { chord: null, to: PAGES[key] };
  }

  return { chord: key === LEAD ? at : null, to: null };
};

const KEYS = new Map(
  Object.entries(PAGES).map(([key, to]) => [hrefOf(to), key.toUpperCase()])
);

/** The two keys that open a page, such as `["G", "M"]`, or null for a page that has none. */
export const chordTo = (to: Route) => {
  const key = KEYS.get(hrefOf(to));

  return key === undefined ? null : ([LEAD.toUpperCase(), key] as const);
};

/** The key that opens the New menu, on its own. */
export const NEW_KEY = "c";

/** Whether a person types in `target`, so that a key pressed there is text and no shortcut. */
export const isField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));

const isModified = (event: KeyboardEvent) =>
  event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey;

const OVER =
  'dialog[open], :is([role="dialog"], [role="listbox"], [role="menu"])';

/** Whether something is open over the page, which takes a key before the page does. */
export const isOver = () =>
  [...document.querySelectorAll(OVER)].some(
    (each) => each.closest("[hidden]") === null
  );

/** Whether a key pressed is no shortcut of the page: it is part of another, typed, or for what is open over the page. */
export const isTakenElsewhere = (event: KeyboardEvent) =>
  isModified(event) || isField(event.target) || isOver();
