import type { Kv } from "../../src/hub/enroll.ts";

/** The most a key and its value hold together in a SQLite-backed Durable Object. */
export const MAX_STORED_BYTES = 8 * 1024 * 1024;

const WIDE = /[\u0100-\u{10FFFF}]/u;

/**
 * What a key and its value take together, counting two bytes for each character of a value that
 * holds one past Latin-1, as a Durable Object counts what it stores.
 */
export const storedSize = (key: string, value: string) =>
  key.length + value.length * (WIDE.test(value) ? 2 : 1);

/** A Durable Object's storage, in memory, refusing a value it would refuse. */
export const memoryKv = () => {
  const map = new Map<string, string>();

  const kv: Kv = {
    get: (key) => map.get(key),
    put: (key, value) => {
      if (storedSize(key, value) > MAX_STORED_BYTES) {
        throw new Error("A key and its value cannot be larger than that.");
      }

      map.set(key, value);
    },
    delete: (key) => {
      map.delete(key);
    },
    list: (prefix) => [...map].filter(([key]) => key.startsWith(prefix)),
  };

  return kv;
};
