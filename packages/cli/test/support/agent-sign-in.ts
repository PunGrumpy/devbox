import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { signInsHere } from "@devbox/daemon/sign-in.ts";
import type { AccountDriver } from "@devbox/machine/accounts.ts";
import { Host } from "@devbox/machine/host.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Clock, Effect, Option } from "effect";
import type { FileSystem } from "effect";

import { t3Reader } from "../../src/machine/t3-reader.ts";
import { write } from "./files.ts";
import { makeMachine } from "./host.ts";
import type { FakeMachine } from "./host.ts";
import { runWith } from "./run.ts";
import { signedInCache, signedOutCache, writeT3 } from "./t3.ts";

export const CLAUDE_LINK =
  "https://claude.ai/oauth/authorize?z-Zm9yLWEtdGVzdC1vbmx5LW1hZGUtdXAtY2hhbGxlbmdl";

export const CODEX_LINK = "https://auth.openai.com/codex/device";

export const CODEX_CODE = "A1B2-C3D4E";

/** The code the made-up claude takes. */
export const GOOD_CODE = "made-up-code_0123#made-up-state-4567";

/**
 * How a made-up agent behaves instead of printing its link and waiting. `two-links` writes both at
 * once: a shell that prints them line by line, as the one of macOS does, may have the first read
 * alone. `later-link` prints its second once its mode is another.
 */
export type Mode =
  | "colours"
  | "early"
  | "elsewhere"
  | "endless"
  | "later-link"
  | "never"
  | "no-command"
  | "own-way-out"
  | "slow"
  | "stubborn"
  | "two-links"
  | "usual";

const NOTED = [
  `mode=$(cat "$home/mode" 2>/dev/null)`,
  `echo "$*" >> "$home/ran"`,
  `env | grep -E '^(BROWSER|NO_COLOR)=' | sort > "$home/env"`,
].join("\n");

const claudeIn = (m: FakeMachine) => `#!/bin/sh
home="\${CLAUDE_CONFIG_DIR:-${m.home}/.claude}"
${NOTED}
if [ "$mode" = no-command ]; then echo "unknown command" >&2; exit 1; fi
if [ "$2" = status ]; then
  if [ -f "$home/who" ]; then
    printf '{\\n  "loggedIn": true,\\n  "email": "%s",\\n  "orgId": %s\\n}\\n' "$(cat "$home/who")" "$(cat "$home/org" 2>/dev/null || echo '"org-1"')"; exit 0
  fi
  printf '{\\n  "loggedIn": false,\\n  "authMethod": "none"\\n}\\n'; exit 1
fi
echo $$ >> "$home/pids"
case "$mode" in
  never) exec sleep 300 ;;
  early) echo "could not reach the network" >&2; exit 1 ;;
  slow) sleep 0.4 ;;
  stubborn) trap '' TERM ;;
  endless) exec yes "nothing of use" ;;
esac
printf 'Opening browser to sign in…\\nIf the browser didn’t open, visit:\\n'
case "$mode" in
  elsewhere) echo "https://claude.ai.example.com/oauth/authorize?z-1" ;;
  two-links) cat <<LINKS ;;
${CLAUDE_LINK}
${CLAUDE_LINK}-other
LINKS
  later-link)
    echo "${CLAUDE_LINK}"
    while [ "$(cat "$home/mode" 2>/dev/null)" = later-link ]; do sleep 0.01; done
    echo "${CLAUDE_LINK}-other" ;;
  colours) printf '\\033[1m\\033]8;;https://example.com\\033\\\\\\033[34m%s\\033[0m\\033]8;;\\033\\\\\\r\\n' "${CLAUDE_LINK}" ;;
  *) printf 'https://claude.ai/oauth/auth'; sleep 0.03; echo '${CLAUDE_LINK.slice("https://claude.ai/oauth/auth".length)}' ;;
esac
printf 'Paste code here if prompted > '
if [ "$mode" = own-way-out ]; then sleep 0.2; cp "$home/next" "$home/who"; exit 0; fi
read -r code || exit 1
printf '%s' "$code" > "$home/given"
if [ "$code" = "${GOOD_CODE}" ]; then cp "$home/next" "$home/who"; echo "Login successful."; exit 0; fi
echo "Couldn't log in: That code wasn't accepted. $code" >&2
exit 1
`;

const codexIn = (m: FakeMachine) => `#!/bin/sh
home="\${CODEX_HOME:-${m.home}/.codex}"
${NOTED}
if [ "$2" = status ]; then
  if [ -f "$home/who" ]; then echo "Logged in using ChatGPT" >&2; exit 0; fi
  echo "Not logged in" >&2; exit 1
fi
if [ "$mode" = no-command ]; then echo "error: unexpected argument '--device-auth' found" >&2; exit 2; fi
echo $$ >> "$home/pids"
printf '\\nWelcome to Codex [v\\033[90m0.180.0\\033[0m]\\n\\nFollow these steps to sign in with ChatGPT using device code authorization:\\n\\n'
printf '1. Open this link in your browser and sign in to your account\\n   \\033[94m%s\\033[0m\\n\\n' "${CODEX_LINK}"
sleep 0.03
printf '2. Enter this one-time code \\033[90m(expires in 15 minutes)\\033[0m\\n   \\033[94m%s\\033[0m\\n\\n' "${CODEX_CODE}"
while [ ! -f "$home/next" ]; do sleep 0.02; done
mv "$home/next" "$home/who"
`;

export interface FakeAccount {
  readonly id: string;
  readonly driver: AccountDriver;
  readonly name?: string;
  readonly mode?: Mode;
  /** Who is signed in, and who will be once somebody signs in. */
  readonly who?: string;
  readonly next?: string;
  /** The organisation it is signed in to, null for none told, or org-1 where this does not say. */
  readonly org?: string | null;
  /** Whether T3 Code knows already that it is signed in. */
  readonly isSeen?: boolean;
  /** Its home in T3 Code's settings: the one devbox makes, unless this says otherwise. Empty is the agent's own. */
  readonly homePath?: string;
  readonly enabled?: boolean;
  readonly program?: string;
}

const HOMES = { claudeAgent: ".claude", codex: ".codex" } as const;

const homePathOf = ({ homePath, id }: FakeAccount) =>
  homePath ?? `~/.agent-accounts/${id}`;

/** The folder a fake account's login is in. */
export const loginDir = (m: FakeMachine, account: FakeAccount) =>
  path.join(
    m.home,
    (homePathOf(account) || `~/${HOMES[account.driver]}`).slice(1)
  );

/** Has the made-up agent of `account` behave by `mode` from now on. */
export const setMode = (m: FakeMachine, account: FakeAccount, mode: Mode) => {
  writeFileSync(path.join(loginDir(m, account), "mode"), mode);
};

/** Who the next sign-in of `account` signs in. For Codex that is also the person agreeing. */
export const setNext = (m: FakeMachine, account: FakeAccount, who: string) => {
  writeFileSync(path.join(loginDir(m, account), "next"), who);
};

/** Has the made-up claude of `account` name `org` as its organisation from now on. */
export const setOrg = (
  m: FakeMachine,
  account: FakeAccount,
  org: string | null
) => {
  writeFileSync(path.join(loginDir(m, account), "org"), JSON.stringify(org));
};

/** Has T3 Code on `m` say from now on whether `account` is signed in. */
export const setSeen = (
  m: FakeMachine,
  { driver, id }: FakeAccount,
  isIn: boolean
) => {
  write(
    path.join(m.home, ".t3", "caches", `${id}.json`),
    JSON.stringify(isIn ? signedInCache(driver) : signedOutCache(driver))
  );
};

type Left = "env" | "given" | "pids" | "ran" | "who";

/** What the made-up agent of `account` left in its home, or null. */
export const leftIn = (m: FakeMachine, account: FakeAccount, file: Left) => {
  const at = path.join(loginDir(m, account), file);

  return existsSync(at) ? readFileSync(at, "utf-8") : null;
};

/** Whether a command that signs `account` in still runs. */
export const stillRuns = (m: FakeMachine, account: FakeAccount) =>
  (leftIn(m, account, "pids") ?? "")
    .split("\n")
    .filter((pid) => pid !== "")
    .some((pid) => {
      try {
        process.kill(Number(pid), 0);

        return true;
      } catch {
        return false;
      }
    });

/** A machine whose T3 Code has `accounts`, with a made-up `claude` and `codex` that run for real. */
export const machineToSignInOn = (
  accounts: readonly FakeAccount[],
  over: Parameters<typeof makeMachine>[0] = {}
) => {
  const m = makeMachine(over);
  const bin = path.join(m.base, "agents");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(bin, "claude"), claudeIn(m), { mode: 0o755 });
  writeFileSync(path.join(bin, "codex"), codexIn(m), { mode: 0o755 });

  const programs = {
    claudeAgent: path.join(bin, "claude"),
    codex: path.join(bin, "codex"),
  } as const;

  for (const account of accounts) {
    const { mode, next = "a@example.com", who } = account;
    mkdirSync(loginDir(m, account), { recursive: true });

    if (mode !== undefined) {
      setMode(m, account, mode);
    }

    if (account.driver === "claudeAgent") {
      setNext(m, account, next);
    }

    if (who !== undefined) {
      writeFileSync(path.join(loginDir(m, account), "who"), who);
    }

    if (account.org !== undefined) {
      setOrg(m, account, account.org);
    }
  }

  writeT3(path.join(m.home, ".t3"), {
    settings: {
      providerInstances: Object.fromEntries(
        accounts.map((account) => [
          account.id,
          {
            driver: account.driver,
            displayName: account.name ?? account.id,
            enabled: account.enabled ?? true,
            config: {
              binaryPath: account.program ?? programs[account.driver],
              homePath: homePathOf(account),
            },
          },
        ])
      ),
    },
    caches: Object.fromEntries(
      accounts.map(({ driver, id, isSeen = false }) => [
        id,
        isSeen ? signedInCache(driver) : signedOutCache(driver),
      ])
    ),
  });

  const runsHere = [m.base, "/nowhere/"];

  m.respondLater = ([program = "", ...args], env) =>
    runsHere.some((where) => program.startsWith(where))
      ? Effect.provide(
          Effect.flatMap(Host, (host) => host.run([program, ...args], { env })),
          Host.layer
        )
      : undefined;

  return m;
};

const hubOf = (m: FakeMachine) =>
  Effect.map(
    signInsHere({ t3Reader, home: m.home, who: "workspace" }),
    (signIns) => {
      const ask = (fields: Fields) =>
        signIns.signIn({
          fields,
          key: "made-up",
          hasMore: false,
          via: "socket",
          hubUrl: Option.none(),
        });

      return {
        ask,
        t3Reader: signIns.t3Reader,
        t3ReaderFor: signIns.t3ReaderFor,
        state: (fields: Fields) =>
          Effect.map(ask(fields), ({ body }) =>
            "signIn" in body ? body.signIn : body
          ),
      };
    }
  );

/**
 * What a hub's asks about sign-ins on `m` come to, as Effects for `use`. The agents still waiting when
 * it is done end with it. Without `clock` it is this computer's.
 */
export const signingInOn = async <A, E>(
  m: FakeMachine,
  use: (
    hub: Effect.Success<ReturnType<typeof hubOf>>
  ) => Effect.Effect<A, E, Host | FileSystem.FileSystem>,
  clock?: Clock.Clock
) => {
  const whole = Effect.scoped(Effect.flatMap(hubOf(m), use));

  const { err, value } = await runWith(
    m,
    clock === undefined
      ? whole
      : Effect.provideService(whole, Clock.Clock, clock)
  );

  return { err, value };
};
