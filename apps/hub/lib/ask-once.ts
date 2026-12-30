import type { FetchLike } from "@/lib/auth";
import { forgetEarly, takeEarly } from "@/lib/early";

interface Open {
  readonly answer: Promise<Response>;
  readonly body: string;
}

const opens = new Map<string, Open>();

const forgetOnceDone = async (place: string, open: Open) => {
  await Promise.allSettled([open.answer]);

  if (opens.get(place) === open) {
    opens.delete(place);
  }
};

/**
 * Sends a change once. A page that is left forgets what it asked for, so a person who comes back
 * can ask for the same again before the first has its answer: that one gets the first's answer.
 * Only the last change to a place counts as the same. After Member then Owner, Member is new.
 */
export const askOnce: FetchLike = async (input, init) => {
  const method = init?.method ?? "GET";

  if (method === "GET") {
    return (await takeEarly(input, init?.signal)) ?? (await fetch(input, init));
  }

  forgetEarly();

  const place = JSON.stringify([method, input]);
  const body = JSON.stringify(init?.body ?? null);
  let open = opens.get(place);

  if (open?.body !== body) {
    open = { answer: fetch(input, init), body };
    opens.set(place, open);
    void forgetOnceDone(place, open);
  }

  const answer = await open.answer;

  return answer.clone();
};
