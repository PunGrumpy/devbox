import { z } from "zod";

import { accountDriverOf } from "@/lib/copy-ask";
import { pastedCode, SIGN_IN_SECONDS } from "@/lib/sign-in-ask";
import type { SignInFailure } from "@/lib/sign-in-ask";
import type { SignInState } from "@/lib/sign-in-request";

import { datasetOf } from "./datasets";
import type { FakeMachine, Snapshot } from "./fake-hub";
import { refuse } from "./refuse";
import type { FakeAccount } from "./t3-work";

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_GATEWAY_TIMEOUT = 504;

const SECOND = 1000;
const LINK_MS = 900;
const CHECK_MS = 1200;
const DEVICE_MS = 12 * SECOND;
const REPORT_MS = 5 * SECOND;

const CLAUDE_LINK =
  "https://claude.ai/oauth/authorize?code=true&client_id=made-up&response_type=code&state=made-up";

const CODEX_LINK = "https://auth.openai.com/codex/device";

type End =
  | SignInFailure
  | "elsewhere"
  | "forgets"
  | "same"
  | "silent"
  | "slow"
  | "soon-over";

/**
 * How a sign-in ends for the accounts of `signs-1` by their ids, one of each kind there is. Every
 * other one goes well: a code of the right shape is taken, unless it starts with `wrong` or `same`,
 * and Codex is signed in after twelve seconds. A code that starts with `other` signs in to an account
 * that no machine has.
 */
export const ENDS = new Map<string, End>([
  ["claudeAgent_early", "ended"],
  ["claudeAgent_elsewhere", "elsewhere"],
  ["claudeAgent_forgets", "forgets"],
  ["claudeAgent_none", "no-agent"],
  ["claudeAgent_old", "old-agent"],
  ["claudeAgent_quiet", "no-link"],
  ["claudeAgent_same", "same"],
  ["claudeAgent_silent", "silent"],
  ["claudeAgent_slow", "slow"],
  ["claudeAgent_soon", "soon-over"],
  ["claudeAgent_wrong", "wrong-code"],
]);

const SOON_SECONDS = 8;
const SLOW_LINK_MS = 9 * SECOND;

interface Going {
  readonly account: FakeAccount;
  readonly at: number;
  code: string | null;
  codeAt: number;
  isStopped: boolean;
}

const going = new Map<string, Going>();

interface Done {
  readonly at: number;
  readonly isOther: boolean;
}

const signedIn = new Map<string, Done>();

const keyOf = (request: Request, machine: string, account: string) =>
  `${datasetOf(request)}/${machine}/${account}`;

const askSchema = z.union([
  z.strictObject({
    account: z.string(),
    act: z.enum(["look", "start", "stop"]),
  }),
  z.strictObject({
    account: z.string(),
    act: z.literal("code"),
    code: z.string(),
  }),
]);

const failed = (why: SignInFailure) =>
  ({ at: "failed", why }) satisfies SignInState;

const ENDS_AT_ONCE: ReadonlySet<End> = new Set([
  "ended",
  "no-agent",
  "no-link",
  "old-agent",
]);

const isFailure = (end: End): end is SignInFailure => ENDS_AT_ONCE.has(end);

const secondsOf = (end: End | undefined) =>
  end === "soon-over" ? SOON_SECONDS : SIGN_IN_SECONDS;

const afterCode = (
  code: string,
  codeAt: number,
  end: End | undefined,
  siblings: readonly FakeAccount[]
) => {
  if (Date.now() - codeAt < CHECK_MS) {
    return { at: "checking" } satisfies SignInState;
  }

  if (end === "wrong-code" || code.startsWith("wrong")) {
    return failed("wrong-code");
  }

  const [same] = siblings;

  return same !== undefined && (end === "same" || code.startsWith("same"))
    ? ({ at: "signed-in", same: same.id } satisfies SignInState)
    : ({ at: "signed-in" } satisfies SignInState);
};

const stateOf = (
  { account, at, code, codeAt, isStopped }: Going,
  siblings: readonly FakeAccount[]
) => {
  const end = ENDS.get(account.id);
  const age = Date.now() - at;
  const secondsLeft = secondsOf(end) - Math.floor(age / SECOND);

  if (isStopped) {
    return failed("stopped");
  }

  if (age < (end === "slow" ? SLOW_LINK_MS : LINK_MS)) {
    return { at: "asking" } satisfies SignInState;
  }

  if (end !== undefined && isFailure(end)) {
    return failed(end);
  }

  if (code !== null) {
    return afterCode(code, codeAt, end, siblings);
  }

  if (secondsLeft <= 0) {
    return failed("late");
  }

  if (accountDriverOf(account.driver) === "codex") {
    return age > DEVICE_MS
      ? ({ at: "signed-in" } satisfies SignInState)
      : ({
          at: "waiting",
          code: "ABCD-12345",
          driver: "codex",
          link: CODEX_LINK,
          secondsLeft,
        } satisfies SignInState);
  }

  return {
    at: "waiting",
    driver: "claudeAgent",
    link:
      end === "elsewhere" ? "https://login.example.test/oauth" : CLAUDE_LINK,
    secondsLeft,
  } satisfies SignInState;
};

const statusOf = ({ at }: SignInState) => {
  if (at === "failed") {
    return HTTP_CONFLICT;
  }

  return at === "signed-in" ? HTTP_OK : HTTP_ACCEPTED;
};

const isBusy = ({ at }: SignInState) => at === "asking" || at === "checking";

const settled = async (
  one: Going,
  siblings: readonly FakeAccount[],
  turns = 5
): Promise<SignInState> => {
  const now = stateOf(one, siblings);

  if (!isBusy(now) || turns === 0) {
    return now;
  }

  await Bun.sleep(SECOND / 2);

  return await settled(one, siblings, turns - 1);
};

const start = (key: string, account: FakeAccount) => {
  const one: Going = {
    account,
    at: Date.now(),
    code: null,
    codeAt: 0,
    isStopped: false,
  };

  going.set(key, one);

  return one;
};

const told = (state: SignInState) =>
  Response.json(
    state.at === "failed"
      ? { ...state, error: "Nobody was signed in there." }
      : state,
    { status: statusOf(state) }
  );

const noWait = (name: string) =>
  refuse(
    HTTP_NOT_FOUND,
    `That sign-in no longer waits on ${name}. Start it again.`
  );

const takeCode = (one: Going, code: string) => {
  if (one.code === null) {
    one.code = code;
    one.codeAt = Date.now();
  }
};

/**
 * A sign-in as a machine takes it. It asks the agent's site nothing, and a code of the right shape is
 * all it wants.
 */
export const signInOp = async (request: Request, machine: FakeMachine) => {
  const body = askSchema.safeParse(await request.json().catch(() => null));
  const { accounts = [], name } = machine;

  const isCode =
    body.success &&
    (body.data.act !== "code" || pastedCode(body.data.code) !== null);

  if (!isCode) {
    return refuse(HTTP_BAD_REQUEST, "Send an account and what to do.");
  }

  if (machine.copying?.signsIn !== true) {
    return refuse(
      HTTP_CONFLICT,
      `${name} runs an older devbox. Update it, then try again.`
    );
  }

  const asked = body.data;
  const key = keyOf(request, name, asked.account);
  const account = accounts.find(({ id }) => id === asked.account);

  if (account === undefined) {
    return refuse(
      HTTP_NOT_FOUND,
      `T3 Code on ${name} has no such account that this hub can sign in.`
    );
  }

  const end = ENDS.get(account.id);
  const one = asked.act === "start" ? start(key, account) : going.get(key);

  if (one === undefined || (end === "forgets" && asked.act === "code")) {
    going.delete(key);

    return noWait(name);
  }

  if (asked.act === "code") {
    if (end === "silent") {
      return refuse(
        HTTP_GATEWAY_TIMEOUT,
        `${name} did not answer in time. Try again.`
      );
    }

    takeCode(one, asked.code);
  }

  if (asked.act === "stop") {
    one.isStopped = true;
  }

  const state = await settled(
    one,
    accounts.filter(
      ({ driver, id, signedIn: isIn }) =>
        driver === account.driver && id !== account.id && isIn === true
    )
  );

  if (state.at === "signed-in" && !signedIn.has(key)) {
    signedIn.set(key, {
      at: Date.now() + REPORT_MS,
      isOther: one.code?.startsWith("other") === true,
    });
  }

  return told(state);
};

const NOBODY = 900;

const numberOf = ({ machines }: Snapshot, id: string) =>
  machines
    .flatMap(({ accounts = [] }) => accounts)
    .find((account) => account.id === id && account.sameAs !== undefined)
    ?.sameAs;

/**
 * The snapshot with the accounts signed in from the page, as each machine reports them a while later.
 */
export const withSignIns = (request: Request, shown: Snapshot) =>
  ({
    ...shown,
    machines: shown.machines.map((machine) =>
      machine.accounts === undefined
        ? machine
        : {
            ...machine,
            accounts: machine.accounts.map((account) => {
              const done = signedIn.get(
                keyOf(request, machine.name, account.id)
              );

              if (done === undefined || done.at > Date.now()) {
                return account;
              }

              const number = numberOf(shown, account.id);

              return number === undefined
                ? { ...account, signedIn: true }
                : {
                    ...account,
                    sameAs: done.isOther ? number + NOBODY : number,
                    signedIn: true,
                  };
            }),
          }
    ),
  }) satisfies Snapshot;

let answers = 0;

/**
 * The snapshot with new numbers for the accounts that are the same, as a hub gives them out for one
 * answer alone.
 */
export const withNumbers = (shown: Snapshot) => {
  answers += 1;

  const by = answers * 10_000;

  return {
    ...shown,
    machines: shown.machines.map((machine) =>
      machine.accounts?.some(({ sameAs }) => sameAs !== undefined) === true
        ? {
            ...machine,
            accounts: machine.accounts.map((account) =>
              account.sameAs === undefined
                ? account
                : { ...account, sameAs: account.sameAs + by }
            ),
          }
        : machine
    ),
  } satisfies Snapshot;
};
