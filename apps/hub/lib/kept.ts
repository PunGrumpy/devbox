import { useEffect, useState } from "react";

const MOST = 200;

/**
 * Names the browser's current history entry, the same on every visit to it, or null where a browser
 * cannot say, which keeps nothing.
 */
const entryKey = () =>
  "navigation" in globalThis
    ? (globalThis.navigation.currentEntry?.key ?? null)
    : null;

/**
 * What a person left on a page, held for each history entry, so Back finds it as it was and a new
 * visit starts clean. It holds the last `most` and lasts as long as the page does, so nothing typed
 * is written to the disk. Never keep a secret in it.
 */
export const createKept = <Value>(placeOf = entryKey, most = MOST) => {
  const held = new Map<string, Value>();

  const at = (name: string) => {
    const place = placeOf();

    return place === null ? null : JSON.stringify([place, name]);
  };

  return {
    keep: (name: string, value: Value) => {
      const key = at(name);

      if (key === null || held.get(key) === value) {
        return;
      }

      held.delete(key);
      held.set(key, value);

      for (const old of [...held.keys()].slice(0, -most)) {
        held.delete(old);
      }
    },
    read: (name: string) => {
      const key = at(name);

      return key === null ? undefined : held.get(key);
    },
  };
};

type Kept<Value> = ReturnType<typeof createKept<Value>>;

/** State that `kept` holds under `name`, which starts as `start` on a page nobody left. */
export const useKept = <Value>(
  kept: Kept<Value>,
  name: string,
  start: Value
) => {
  const [value, setValue] = useState(() => kept.read(name) ?? start);

  useEffect(() => {
    kept.keep(name, value);
  });

  return [value, setValue] as const;
};

const words = createKept<string>();

/** What is typed in a page's search, or in a field of a form that holds no secret. */
export const useKeptWords = (name: string, start = "") =>
  useKept(words, name, start);
