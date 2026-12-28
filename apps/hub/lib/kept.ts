import { useEffect, useRef, useState } from "react";
import { z } from "zod";

const MOST = 200;

const entryKey = () =>
  "navigation" in globalThis
    ? (globalThis.navigation.currentEntry?.key ?? null)
    : null;

const placeSchema = z.tuple([z.string(), z.string()]);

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
 * visit starts clean. It holds the last `most` and lasts as long as the page does, and the only part
 * that leaves this memory is what `carry` has come back after a sign-in. A browser that does not
 * name its history entries keeps nothing. A value with an address that has a login in it is not
 * held at all, not even without that part, since half of a form is worse than none. Never keep a
 * secret in it.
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
    here: () => {
      const place = placeOf();

      return [...held].flatMap(([key, value]) => {
        const [of, name] = placeSchema.parse(JSON.parse(key));

        return of === place ? [{ name, value }] : [];
      });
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

/** What a memory holds for the address the person is at, as text that `put` reads again. */
interface Carried {
  readonly put: (name: string, json: string) => void;
  readonly take: () => readonly {
    readonly json: string;
    readonly name: string;
  }[];
}

/** The memories `carry` was told of, each by its id. */
export const carried = new Map<string, Carried>();

/**
 * Has what `memory` holds come back after a sign-in, which leaves the page and loads it again. What
 * comes back is read by `schema`, since a newer page may keep something else under the same `id`.
 */
export const carry = <Value>(
  memory: Memory<Value>,
  id: string,
  schema: z.ZodType<Value>,
  memories = carried
) => {
  memories.set(id, {
    put: (name, json) => {
      const read = schema.safeParse(JSON.parse(json));

      if (read.success) {
        memory.keep(name, read.data);
      }
    },
    take: () =>
      memory
        .here()
        .map(({ name, value }) => ({ json: JSON.stringify(value), name })),
  });

  return memory;
};

/**
 * Makes a hook like `useState` whose value a page finds again under `name` on the way back. The
 * third thing it gives lets go of the value, as `useKeep` does.
 */
export const createKept =
  <Value>(memory = createMemory<Value>()) =>
  (name: string, start: Value) => {
    const [value, setValue] = useState(() => memory.read(name) ?? start);

    return [value, setValue, useKeep(memory, name, value)] as const;
  };

/** What is typed in a page's search, or in a field of a form that holds no secret. */
export const useKeptWords = createKept(
  carry(createMemory<string>(), "words", z.string())
);
