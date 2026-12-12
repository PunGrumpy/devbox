import { Result } from "effect";

import { gateOf, githubSignInOf, SIGN_IN_PATH } from "../../src/hub/github.ts";
import { githubSettings, OWNER_ID } from "./github.ts";

const ORIGIN = "https://hub.example.com";

const gate = gateOf(
  Result.getSuccess(githubSignInOf(githubSettings(`${ORIGIN}/`, [OWNER_ID])))
);

const signIn = async () => {
  const answer = await gate({
    method: "POST",
    url: SIGN_IN_PATH,
    headers: {
      host: "hub.example.com",
      origin: ORIGIN,
      "content-type": "application/json",
    },
    body: JSON.stringify({ callbackURL: "/", provider: "github" }),
  });

  return answer instanceof Response ? answer.status : 0;
};

const statuses = await Promise.all(Array.from({ length: 8 }, signIn));

process.stdout.write(`${JSON.stringify(statuses)}\n`);

process.exit(0);
