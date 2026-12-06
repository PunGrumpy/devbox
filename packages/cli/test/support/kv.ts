import type { Kv } from "../../src/hub/enroll.ts";

/** A Durable Object's storage, in memory. */
export const memoryKv = () => {
  const map = new Map<string, string>();

  const kv: Kv = {
    get: (key) => map.get(key),
    put: (key, value) => {
      map.set(key, value);
    },
    delete: (key) => {
      map.delete(key);
    },
    list: (prefix) => [...map].filter(([key]) => key.startsWith(prefix)),
  };

  return kv;
};
