import type { FetchLike } from "@/lib/auth";

const open = new Map<string, Promise<Response>>();

const send = async (key: string, ...asked: Parameters<FetchLike>) => {
  try {
    return await fetch(...asked);
  } finally {
    open.delete(key);
  }
};

/**
 * Sends a change once. A page that is left forgets what it asked for, so a person who comes back
 * can ask for the same again before the first has its answer: that one gets the first's answer.
 */
export const askOnce: FetchLike = async (input, init) => {
  const method = init?.method ?? "GET";

  if (method === "GET") {
    return await fetch(input, init);
  }

  const key = JSON.stringify([method, input, init?.body ?? null]);
  const asked = open.get(key) ?? send(key, input, init);

  open.set(key, asked);
  const answer = await asked;

  return answer.clone();
};
