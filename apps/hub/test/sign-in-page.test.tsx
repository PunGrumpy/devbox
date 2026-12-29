import { afterEach, describe, expect, test } from "bun:test";

import { z } from "zod";

import type { Account, Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";
import { signingInStore } from "@/lib/signing-in";

import { button } from "./support/buttons";
import { account, edge } from "./support/copying";
import type { Asked } from "./support/live-page";
import { livePage } from "./support/live-page";
import { settle, step } from "./support/step";
import { typeIn } from "./support/type-in";

const LINK = "https://claude.ai/oauth/authorize?code=true&state=made-up";
const PAGE = "https://auth.openai.com/codex/device";
const CODE = "made-up-code#made-up-state";

const askSchema = z.object({
  account: z.string(),
  act: z.string(),
  code: z.string().optional(),
});

type Ask = z.infer<typeof askSchema>;

interface Said {
  readonly body: Readonly<Record<string, number | string>>;
  readonly status: number;
}

const CLAUDE: Said = {
  body: { at: "waiting", driver: "claudeAgent", link: LINK, secondsLeft: 900 },
  status: 202,
};

const CODEX: Said = {
  body: {
    at: "waiting",
    code: "ABCD-12345",
    driver: "codex",
    link: PAGE,
    secondsLeft: 900,
  },
  status: 202,
};

const SIGNED_IN: Said = { body: { at: "signed-in" }, status: 200 };

const failed = (why: string) =>
  ({
    body: { at: "failed", error: "Nobody was signed in there.", why },
    status: 409,
  }) satisfies Said;

const asks: Ask[] = [];
const planned = new Map<string, Said>();

const usual = ({ account: id, act }: Ask) => {
  if (act === "stop") {
    return failed("stopped");
  }

  if (act === "code") {
    return SIGNED_IN;
  }

  return id.startsWith("codex") ? CODEX : CLAUDE;
};

const answers = async (path: string, { body }: Asked) => {
  await Promise.resolve();

  if (!path.endsWith("/sign-in")) {
    return null;
  }

  const ask = askSchema.parse(JSON.parse(body));

  asks.push(ask);

  const said = planned.get(ask.act) ?? usual(ask);

  return { body: JSON.stringify(said.body), status: said.status };
};

const { show } = livePage(1440, 900, answers);

const signedOut = (id: string, name: string, over: Partial<Account> = {}) =>
  account(id, name, { signedIn: false, ...over });

const ACCOUNTS = [
  signedOut("claudeAgent_2", "Home"),
  signedOut("claudeAgent_3", "Lab"),
  signedOut("codex_1", "Night shift", { driver: "codex" }),
  account("claudeAgent_4", "Work"),
];

const CAN = { off: [], signsIn: true, unlisted: 0 };

const machineWith = (over: Partial<Machine> = {}) =>
  edge({ accounts: ACCOUNTS, copying: CAN, name: "build-2", ...over });

const openCopy = async (
  machine: Machine = machineWith(),
  role: Role = "owner"
) => {
  await show(
    "#/copy?from=edge-7&to=build-2",
    [edge(), machine],
    [],
    "signed-in",
    role
  );
  await settle();
};

const openAgents = async (
  machine: Machine = machineWith(),
  role: Role = "owner"
) => {
  await show("#/agents", [machine], [], "signed-in", role);
  await settle();
};

const said = () => document.querySelector("main")?.textContent ?? "";

const press = async (name: string) => {
  const target = button(name);

  if (target === undefined) {
    throw new Error(`no button says ${name}`);
  }

  await step(() => {
    target.focus();
    target.click();
  });
  await settle();
};

const field = () =>
  document.querySelector<HTMLInputElement>('input[aria-label="The code"]');

const link = (text: string) =>
  [...document.querySelectorAll("main a")].find(
    ({ textContent }) => textContent === text
  );

const sendCode = async (text: string) => {
  field()?.focus();
  await step(() => {
    typeIn(field(), text);
  });
  await step(() => {
    field()?.form?.requestSubmit();
  });
  await settle();
};

const signInButtons = () =>
  [...document.querySelectorAll("main button")].flatMap((each) =>
    each.textContent === "Sign in" ? [each.getAttribute("aria-label")] : []
  );

const focused = () => document.activeElement?.getAttribute("aria-label");

const open = { agents: openAgents, copy: openCopy };

afterEach(async () => {
  await step(() => {
    signingInStore.takeBack();
    signingInStore.settle({
      ...machineWith(),
      accounts: ACCOUNTS.map((each) => ({ ...each, signedIn: true })),
    });
  });
  await settle();
  asks.length = 0;
  planned.clear();
});

describe.each(["copy", "agents"] as const)(
  "signing in on the %s page",
  (at) => {
    test("starts with one press, and shows the link in a new tab that learns nothing of the hub", async () => {
      await open[at]();
      expect(signInButtons()).toEqual([
        "Sign in to Home on build-2",
        "Sign in to Lab on build-2",
        "Sign in to Night shift on build-2",
      ]);
      expect(asks).toEqual([]);

      await press("Sign in to Home on build-2");

      const page = link("Open claude.ai");

      expect(asks).toEqual([{ account: "claudeAgent_2", act: "start" }]);
      expect(page?.getAttribute("href")).toBe(LINK);
      expect(page?.getAttribute("target")).toBe("_blank");
      expect(page?.getAttribute("rel")).toBe("noreferrer noopener");
      expect(focused()).toBe("Cancel signing in to Home on build-2");
    });

    test("sends the code as it was meant, closes the row and goes to the next button without pressing it", async () => {
      await open[at]();
      await press("Sign in to Home on build-2");

      expect(field()?.getAttribute("autocomplete")).toBe("off");

      await sendCode(`  ${CODE}\n`);

      expect(asks.at(-1)).toEqual({
        account: "claudeAgent_2",
        act: "code",
        code: CODE,
      });
      expect(field()).toBeNull();
      expect(said()).toContain("Signed in");
      expect(signInButtons()).toEqual([
        "Sign in to Lab on build-2",
        "Sign in to Night shift on build-2",
      ]);
      expect(focused()).toBe("Sign in to Lab on build-2");
      expect(asks).toHaveLength(2);
    });

    test("keeps half a code to itself, and says what is missing", async () => {
      await open[at]();
      await press("Sign in to Home on build-2");
      await sendCode("made-up-code");

      expect(said()).toContain("That is not the whole code.");
      expect(field()?.getAttribute("aria-invalid")).toBe("true");
      expect(asks).toHaveLength(1);
    });

    test("shows Codex's code to copy, and takes none", async () => {
      await open[at]();
      await press("Sign in to Night shift on build-2");

      expect(said()).toContain("ABCD-12345");
      expect(button("Copy the code")).toBeDefined();
      expect(link("Open auth.openai.com")?.getAttribute("href")).toBe(PAGE);
      expect(field()).toBeNull();
    });

    test("has one open at a time", async () => {
      await open[at]();
      await press("Sign in to Home on build-2");
      await press("Sign in to Lab on build-2");

      expect(
        document.querySelectorAll('input[aria-label="The code"]')
      ).toHaveLength(1);
      expect(asks).toContainEqual({ account: "claudeAgent_2", act: "stop" });
      expect(button("Cancel signing in to Lab on build-2")).toBeDefined();
    });

    test("ends on the machine when it is taken back", async () => {
      await open[at]();
      await press("Sign in to Home on build-2");
      await press("Cancel signing in to Home on build-2");

      expect(asks.at(-1)).toEqual({ account: "claudeAgent_2", act: "stop" });
      expect(field()).toBeNull();
      expect(focused()).toBe("Sign in to Home on build-2");
    });

    test("gets a new link in one press after a wrong code", async () => {
      planned.set("code", failed("wrong-code"));
      await open[at]();
      await press("Sign in to Home on build-2");
      await sendCode(CODE);

      expect(said()).toContain("Claude Code did not take that code.");
      expect(document.activeElement?.textContent).toBe("Get a new link");

      await press("Get a new link");
      expect(asks.at(-1)).toEqual({ account: "claudeAgent_2", act: "start" });
      expect(field()).not.toBeNull();
    });

    test("says when it is the account another one has, and offers to sign in again", async () => {
      planned.set("code", {
        body: { at: "signed-in", same: "claudeAgent_4" },
        status: 200,
      });
      await open[at]();
      await press("Sign in to Home on build-2");
      await sendCode(CODE);

      expect(said()).toContain("This is the same account as Work.");

      await press("Sign in again");
      expect(asks.at(-1)).toEqual({ account: "claudeAgent_2", act: "start" });
    });

    test("shows no link that leads elsewhere, and gives the command instead", async () => {
      planned.set("start", {
        body: { ...CLAUDE.body, link: "https://claude.ai.example.com/oauth" },
        status: 202,
      });
      await open[at]();
      await press("Sign in to Home on build-2");

      expect(said()).toContain("gave a link that does not lead to claude.ai");
      expect(link("Open claude.ai")).toBeUndefined();
      expect(
        [...document.querySelectorAll("a")].filter(({ href }) =>
          href.includes("claude.ai.example.com")
        )
      ).toEqual([]);
      expect(said()).toContain("claude auth login");
    });

    test("keeps the command one press away", async () => {
      await open[at]();
      expect(said()).not.toContain("claude auth login");

      await press("Command for Home on build-2");
      expect(said()).toContain(
        "CLAUDE_CONFIG_DIR=~/.agent-accounts/claudeAgent_2 claude auth login"
      );
      expect(asks).toEqual([]);
    });

    test.each(["member", "viewer"] as const)(
      "is not for a %s",
      async (role) => {
        await open[at](machineWith(), role);

        expect(said()).toContain("Not signed in");
        expect(signInButtons()).toEqual([]);
      }
    );

    test("gives the command alone where the machine has an older devbox", async () => {
      await open[at](machineWith({ copying: { off: [], unlisted: 0 } }));

      expect(signInButtons()).toEqual([]);
      expect(said()).toContain("claude auth login");
    });
  }
);

describe("signing in to one account after the other", () => {
  test("says to sign out at claude.ai first, but not before the first one", async () => {
    const words =
      "Sign out at claude.ai first, or open the link in a private window.";

    const none = ACCOUNTS.map((each) => ({ ...each, signedIn: false }));

    await openCopy(machineWith({ accounts: none }));
    await press("Sign in to Home on build-2");
    expect(said()).not.toContain(words);

    await sendCode(CODE);
    await press("Sign in to Lab on build-2");
    expect(said()).toContain(words);
  });

  test("counts them at once, before the machine reports", async () => {
    await openCopy();
    expect(said()).toContain("0 of 3 signed in");
    await press("Sign in to Home on build-2");
    await sendCode(CODE);
    expect(said()).toContain("1 of 3 signed in");
  });

  test("tells an owner of an older devbox how to get the link on this page", async () => {
    const old = machineWith({ copying: { off: [], unlisted: 0 } });

    await openCopy(old);
    expect(said()).toContain("this page signs them in with a link");

    await openCopy(old, "member");
    expect(said()).not.toContain("this page signs them in with a link");
  });
});
