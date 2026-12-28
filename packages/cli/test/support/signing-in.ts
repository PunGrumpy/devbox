import { gateOf } from "../../src/hub/github.ts";
import type { People } from "../../src/hub/people.ts";
import { ORIGIN } from "./durable-object.ts";
import { walkSignIn } from "./github.ts";
import type { Send } from "./github.ts";
import { received } from "./hubs.ts";

/** Signs GitHub accounts in to a hub with these people, and says who a cookie is there. */
export const signingIn = (
  people: People,
  signIn: Parameters<typeof gateOf>[0]
) => {
  const gate = gateOf(signIn, people);

  const toGate = (async (method, url, headers, body) => {
    const answer = await gate(received(method, url, headers, body));

    if (!(answer instanceof Response)) {
      throw new TypeError(`the hub routed ${method} ${url}`);
    }

    return answer;
  }) satisfies Send;

  return {
    toGate,
    signIn: async (id: number) => await walkSignIn(toGate, ORIGIN, id),
    caller: async (cookie: string) => {
      const answer = await gate(received("GET", "/api/login", { cookie }));

      return answer instanceof Response ? null : answer.caller;
    },
  };
};
