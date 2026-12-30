import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { hasPart } from "@/components/has-part";
import { UsersTab } from "@/components/users";
import { snapshotSchema } from "@/lib/machines";
import type { Machine, Users } from "@/lib/machines";
import { standingOf, usersView } from "@/lib/users";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { elementsOf, textOf } from "./support/markup";
import { step } from "./support/step";

await hasPart.ask();

const NOW = Date.parse("2026-12-02T10:00:00Z");

const key = (comment: string | null, at = 0) => ({
  comment,
  fingerprint: `SHA256:made-up-fingerprint-${at}`,
  type: "ssh-ed25519",
});

const USERS = {
  more: 0,
  others: [
    { admin: true, lastLogin: "2026-11-29T10:00:00Z", name: "mint" },
    { admin: false, name: "deploy" },
  ],
  own: {
    admin: false,
    keys: { listed: [key("laptop"), key(null, 1)], more: 0 },
    lastLogin: "2026-12-02T08:00:00Z",
    name: "dev",
  },
} satisfies Users;

const ALONE = { ...USERS, others: [] } satisfies Users;

const bare = (over: Partial<Machine> = {}) =>
  machine("box-1", {
    chosen: { agents: ["claude"], apps: ["t3"], skills: [], tools: [] },
    runs: [],
    ...over,
  });

const box = (over: Partial<Machine> = {}) => bare({ users: USERS, ...over });

const tab = (of: Machine, user?: string) =>
  renderToStaticMarkup(
    <UsersTab machine={of} now={NOW} user={user}>
      <p>What is installed</p>
    </UsersTab>
  );

const words = (html: string) => textOf(html).replaceAll("&#x27;", "'");

const shownFor = (user?: string) => {
  const view = usersView(box(), user);

  return view.kind === "listed"
    ? [view.listed.map(({ name }) => name), view.picked.name, view.unknown]
    : view.kind;
};

const agents = () =>
  [...document.querySelectorAll<HTMLElement>("button[aria-expanded]")].find(
    ({ textContent }) => textContent?.startsWith("Agents")
  );

const rowsOf = (html: string) =>
  elementsOf(html, "nav a").map(({ attributes }) => [
    attributes.get("href"),
    attributes.get("aria-current") ?? null,
    attributes.get("tabindex"),
  ]);

const settingsOf = (html: string) =>
  elementsOf(html, "li").map(({ text }) => text);

const isInstalledHidden = (html: string) =>
  /hidden=""[^>]*><p>What is installed/u.test(html);

const sent = ({ users }: { users?: unknown }) =>
  snapshotSchema.parse({
    generatedAt: "2026-12-02T02:49:48Z",
    history: {
      sampleSeconds: 60,
      startedAt: "2026-12-01T02:50:00Z",
      states: {},
    },
    latest: { t3: null },
    machines: [
      {
        here: false,
        kind: "computer",
        name: "box-1",
        state: "online",
        t3: null,
        tailscale: null,
        users,
      },
    ],
    tailscale: true,
  }).machines[0];

describe("the users a machine sends", () => {
  test("are read as the hub sends them", () => {
    expect(sent({ users: USERS })?.users).toEqual(USERS);
  });

  test("are absent from a machine that sends none, or whose own user the page cannot read", () => {
    const { own: _own, ...ownless } = USERS;

    for (const fields of [
      {},
      { users: null },
      { users: "dev" },
      { users: [] },
      { users: ownless },
    ]) {
      const read = sent(fields);

      expect([read?.name, read?.users]).toEqual(["box-1", undefined]);
    }
  });

  test("lose only what the page cannot read", () => {
    const read = sent({
      users: {
        ...USERS,
        more: -4,
        others: [{ admin: "yes", name: "mint" }, { name: 7 }, USERS.others[1]],
        own: {
          ...USERS.own,
          keys: {
            listed: [{ fingerprint: 7 }, key("laptop")],
            more: "many",
          },
          lastLogin: "yesterday",
        },
      },
    })?.users;

    expect(read?.more).toBe(0);
    expect(read?.others.map(({ name }) => name)).toEqual(["deploy"]);
    expect(read?.own.lastLogin).toBeUndefined();
    expect(read?.own.keys).toEqual({ listed: [key("laptop")], more: 0 });
  });
});

describe("usersView", () => {
  test("lists the user devbox runs as first, and picks them unless the address names another", () => {
    const all = ["dev", "mint", "deploy"];

    expect(shownFor()).toEqual([all, "dev", null]);
    expect(shownFor("dev")).toEqual([all, "dev", null]);
    expect(shownFor("deploy")).toEqual([all, "deploy", null]);
    expect(shownFor("Deploy")).toEqual([all, "dev", "Deploy"]);
  });

  test("says why a machine lists nobody, with the one user the hub still knows of", () => {
    const workspace = { heardAt: null, missing: null, user: "dev" };

    expect(usersView(bare({ workspace }))).toEqual({
      kind: "old",
      name: "dev",
    });
    expect(usersView(bare({ kind: "mac" }))).toEqual({
      kind: "mac",
      name: null,
    });
    expect(usersView(bare({ chosen: null, kind: "mac" }))).toEqual({
      kind: "silent",
      name: null,
    });
  });

  test("says what each user is, and nothing of one with nothing to say", () => {
    expect(
      [
        { admin: true, isOwn: true, name: "dev" } as const,
        { admin: false, isOwn: true, name: "dev" } as const,
        { admin: true, isOwn: false, name: "mint" } as const,
        { admin: false, isOwn: false, name: "deploy" } as const,
      ].map(standingOf)
    ).toEqual([
      "Runs devbox, administrator",
      "Runs devbox",
      "Administrator",
      null,
    ]);
  });
});

describe("the Users tab", () => {
  test("lists each user as a link of its own, the picked one alone in the Tab order", () => {
    expect(rowsOf(tab(box()))).toEqual([
      ["#/machines/box-1/users", "true", "0"],
      ["#/machines/box-1/users?user=mint", null, "-1"],
      ["#/machines/box-1/users?user=deploy", null, "-1"],
    ]);
    expect(rowsOf(tab(box(), "deploy")).map(([, current]) => current)).toEqual([
      null,
      null,
      "true",
    ]);
  });

  test("shows what is installed for the user devbox runs as, then how they get in", () => {
    const html = tab(box());

    expect(isInstalledHidden(html)).toBe(false);
    expect(settingsOf(html)).toEqual([
      "In no group that may use sudoA sudoers rule, which only root can read, may still allow it",
      "Last login2h ago",
      "laptopSHA256:made-up-fingerprint-0ssh-ed25519",
      "SSH keySHA256:made-up-fingerprint-1ssh-ed25519",
    ]);
    expect(words(html)).not.toContain("devbox runs as");
  });

  test("shows of another user only what a machine tells anyone, and says why", () => {
    const html = tab(box(), "mint");

    expect(isInstalledHidden(html)).toBe(true);
    expect(settingsOf(html)).toEqual([
      "AdministratorIn a group that may use sudo",
      "Last login3d ago",
    ]);
    expect(words(html)).toContain(
      "devbox runs as dev, not as mint, so it cannot see their agents or keys."
    );
  });

  test("leaves out a last login the machine does not know", () => {
    expect(words(tab(box(), "deploy"))).not.toContain("Last login");
  });

  test("shows its one user with no list and nothing to pick from", () => {
    const html = tab(box({ users: ALONE }));

    expect(rowsOf(html)).toEqual([]);
    expect(elementsOf(html, "[role=combobox]")).toEqual([]);
    expect(elementsOf(html, "h2")[0]?.text).toBe("dev");
  });

  test("says how many users and keys the machine left out", () => {
    const html = tab(
      box({
        users: {
          ...ALONE,
          more: 214,
          own: { ...ALONE.own, keys: { listed: [key("laptop")], more: 1 } },
        },
      })
    );

    expect(rowsOf(html)).toHaveLength(1);
    expect(words(html)).toContain("214 more are not listed.");
    expect(settingsOf(html).at(-1)).toBe("1 more keyIn ~/.ssh/authorized_keys");
  });

  test("tells no key apart from keys it cannot read", () => {
    const { keys: _keys, ...keyless } = ALONE.own;

    const lastRowOf = (own: Users["own"]) =>
      settingsOf(tab(box({ users: { ...ALONE, own } }))).at(-1);

    expect(lastRowOf({ ...keyless, keys: { listed: [], more: 0 } })).toBe(
      "No SSH key~/.ssh/authorized_keys holds none"
    );
    expect(lastRowOf(keyless)).toBe(
      "SSH keysdevbox cannot read ~/.ssh/authorized_keys"
    );
  });

  test("shows the user devbox runs as for a name the machine does not list, and says so", () => {
    const html = tab(box(), "nobody-here");

    expect(words(html)).toContain(
      "box-1 lists no user called “nobody-here”, so this shows dev."
    );
    expect(isInstalledHidden(html)).toBe(false);
  });

  test("keeps all it showed before for a machine that lists nobody, and says why in one line", () => {
    const old = tab(
      bare({ workspace: { heardAt: null, missing: null, user: "dev" } })
    );

    expect(words(old)).toStartWith("devRuns devbox");
    expect(words(old)).toContain("What is installed");
    expect(words(old)).toContain(
      "box-1 runs an older devbox. Run devbox update on box-1 to see who can log in."
    );
    expect(words(tab(bare({ kind: "mac" })))).toContain(
      "box-1 is a Mac, where devbox does not read who can log in."
    );
    expect(words(tab(bare({ chosen: null, spoke: null })))).toBe(
      "What is installed"
    );
  });
});

describe("the Users tab of a live page", () => {
  const { show } = livePage(1280);

  test("keeps what was opened while another user shows", async () => {
    const machines = [box()];

    await show("#/machines/box-1/users", machines);
    await step(() => {
      agents()?.click();
    });
    await show("#/machines/box-1/users?user=mint", machines);

    expect(agents()?.closest("[hidden]")).not.toBeNull();

    await show("#/machines/box-1/users", machines);

    expect(agents()?.getAttribute("aria-expanded")).toBe("true");
    expect(agents()?.closest("[hidden]")).toBeNull();
  });

  test("goes back to the user it last showed from any other tab", async () => {
    await show("#/machines/box-1/users?user=mint", [box()]);
    await show("#/machines/box-1/activity", [box()]);

    expect(
      document
        .querySelector<HTMLElement>("[role=tab][data-tab=users]")
        ?.getAttribute("href")
    ).toBe("#/machines/box-1/users?user=mint");
  });

  test("moves between users with the arrow keys", async () => {
    await show("#/machines/box-1/users", [box()]);

    const rows = [
      ...document.querySelectorAll<HTMLElement>(
        "nav[aria-label='Users of box-1'] a"
      ),
    ];

    const pressed = async (name: string) => {
      await step(() => {
        document.activeElement?.dispatchEvent(
          new window.KeyboardEvent("keydown", { bubbles: true, key: name })
        );
      });

      return rows.findIndex((row) => row.matches(":focus"));
    };

    rows[0]?.focus();

    expect(await pressed("ArrowDown")).toBe(1);
    expect(await pressed("End")).toBe(2);
    expect(await pressed("ArrowDown")).toBe(2);
    expect(await pressed("Home")).toBe(0);
  });
});
