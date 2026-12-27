import { useEffect, useState } from "react";

const MOST = 200;

const entryKey = () =>
  "navigation" in globalThis
    ? (globalThis.navigation.currentEntry?.key ?? null)
    : null;

/**
 * What a person left on a page, held for each history entry, so Back finds it as it was and a new
 * visit starts clean. It holds the last `most` and lasts as long as the page does, so nothing typed
 * is written to the disk. A browser that does not name its history entries keeps nothing. Never keep
 * a secret in it.
 */
export const createMemory = <Value>(placeOf = entryKey, most = MOST) => {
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

/** Makes a hook like `useState` whose value a page finds again under `name` on the way back. */
export const createKept = <Value>() => {
  const memory = createMemory<Value>();

  return (name: string, start: Value) => {
    const [value, setValue] = useState(() => memory.read(name) ?? start);

    useEffect(() => {
      memory.keep(name, value);
    });

    return [value, setValue] as const;
  };
};

/** What is typed in a page's search, or in a field of a form that holds no secret. */
export const useKeptWords = createKept<string>();
