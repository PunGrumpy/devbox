import { useEffect, useRef, useState } from "react";

const MOST = 200;

const entryKey = () =>
  "navigation" in globalThis
    ? (globalThis.navigation.currentEntry?.key ?? null)
    : null;

const isImageOf = (host: string) => host.startsWith("sha256:");

const hasLogin = (word: string) => {
  const [before = "", ...after] = word.split("://");

  if (after.length > 0) {
    const address = after.join("://");

    return (
      address.includes("@") || /^[^/:]*:(?!\d{0,5}(?:\/|$))/u.test(address)
    );
  }

  const [who = "", host] = before.split("@");

  return (
    host !== undefined &&
    ((who.includes(":") && !isImageOf(host)) || /^[^/:]+\//u.test(host))
  );
};

const hasKey = (word: string) =>
  word
    .split(/[?&]/u)
    .slice(1)
    .some((each) =>
      /auth|key|pass|secret|token/iu.test(each.split("=")[0] ?? "")
    );

const holdsLogin = (json: string) =>
  json.split(/["\\\s]+/u).some((word) => hasLogin(word) || hasKey(word));

/**
 * What a person left on a page, held for each history entry, so Back finds it as it was and a new
 * visit starts clean. It holds the last `most` and lasts as long as the page does, so nothing typed
 * is written to the disk. A browser that does not name its history entries keeps nothing. A value
 * with an address that has a login in it is not held at all, not even without that part, since half
 * of a form is worse than none. Never keep a secret in it.
 */
export const createMemory = <Value>(placeOf = entryKey, most = MOST) => {
  const held = new Map<string, Value>();

  const at = (name: string) => {
    const place = placeOf();

    return place === null ? null : JSON.stringify([place, name]);
  };

  return {
    drop: (key: string) => {
      held.delete(key);
    },
    keep: (name: string, value: Value) => {
      const key = at(name);

      if (key === null || held.get(key) === value) {
        return key;
      }

      held.delete(key);

      if (holdsLogin(JSON.stringify(value))) {
        return key;
      }

      held.set(key, value);

      for (const old of [...held.keys()].slice(0, -most)) {
        held.delete(old);
      }

      return key;
    },
    read: (name: string) => {
      const key = at(name);

      return key === null ? undefined : held.get(key);
    },
  };
};

type Memory<Value> = ReturnType<typeof createMemory<Value>>;

/**
 * Keeps `value` in `memory` under `name` for as long as the page shows it. What it gives back lets
 * go of it, for a form whose hub took what it says: that holds after the page has gone elsewhere,
 * and until the value is another.
 */
export const useKeep = <Value>(
  memory: Memory<Value>,
  name: string,
  value: Value
) => {
  const last = useRef<{
    readonly isGone: boolean;
    readonly key: string | null;
    readonly value: Value;
  } | null>(null);

  useEffect(() => {
    if (last.current?.isGone !== true || last.current.value !== value) {
      last.current = { isGone: false, key: memory.keep(name, value), value };
    }
  });

  return () => {
    if (last.current !== null && last.current.key !== null) {
      memory.drop(last.current.key);
      last.current = { ...last.current, isGone: true };
    }
  };
};

/**
 * Makes a hook like `useState` whose value a page finds again under `name` on the way back. The
 * third thing it gives lets go of the value, as `useKeep` does.
 */
export const createKept = <Value>() => {
  const memory = createMemory<Value>();

  return (name: string, start: Value) => {
    const [value, setValue] = useState(() => memory.read(name) ?? start);

    return [value, setValue, useKeep(memory, name, value)] as const;
  };
};

/** What is typed in a page's search, or in a field of a form that holds no secret. */
export const useKeptWords = createKept<string>();
