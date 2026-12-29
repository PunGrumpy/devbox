import "@/components/dotfiles-page";
import { describe, expect, test } from "bun:test";

import { dotfilesPage, refusal, SERVERS, WORK } from "./support/dotfiles-page";
import { change } from "./support/record";

const page = dotfilesPage();

const PROMPT = ".config/starship.toml";

const titles = () =>
  [...(page.main()?.querySelectorAll("h2") ?? [])].map(
    ({ textContent }) => textContent
  );

const newestOf = async (id: string) => {
  const row = await page.kept(id);

  return row?.versions[0] ?? { n: 0, what: "" };
};

const countOf = async (id: string) => {
  const { n } = await newestOf(id);

  return n;
};

const codeIn = () =>
  /DEVBOX_DOTFILES=(?<code>[0-9a-f]{8,})/u.exec(page.said())?.groups?.code ??
  "";

const saveButton = () => page.find("Save").at(0);

describe("the list of dotfiles", () => {
  test("has every set the hub keeps and devbox's own, with how each machine stands", async () => {
    await page.open("#/dotfiles");

    expect(titles()).toEqual(["Work", "Servers", "devbox", "Start another"]);
    expect(page.said()).toContain("cloud-24 behind");
  });

  test("starts from what every machine has on a hub that keeps none", async () => {
    page.hubHas("devbox-data=empty");
    await page.open("#/dotfiles");

    expect(page.said()).toContain("What every machine starts with");
    await page.press("Make it yours");
    expect(location.hash).toBe("#/dotfiles/new");

    await page.follow();
    expect(page.main()?.querySelector("h1")?.textContent).toBe("New dotfiles");
    expect(page.said()).toContain("My dotfiles. Not saved yet");
    expect(await page.kept(WORK)).toBeUndefined();
  });

  test("offers no start on a hub that has nothing to seal files with, and says why", async () => {
    page.hubHas("devbox-data=empty; devbox-store-key=none");
    await page.open("#/dotfiles");

    expect(page.find("Make it yours")).toEqual([]);
    expect(page.said()).toContain("HUB_STORE_KEY");
  });

  test("asks before a new set takes the place of one that is not saved", async () => {
    await page.open("#/dotfiles");
    await page.press("Copy devbox'szsh with a Starship prompt");
    await page.open("#/dotfiles");
    await page.press("From nothingAdd what you want in them");
    expect(page.said()).toContain("This takes their place.");

    await page.press("Start again");
    await page.follow();
    expect(page.said()).toContain("None yet.");
  });

  test("says why the hub did not answer, and asks it again", async () => {
    page.instead(() => refusal(503, "The hub is starting."));
    await page.open("#/dotfiles");
    expect(page.said()).toContain("The hub is starting.");

    page.instead(null);
    await page.press("Try again");
    expect(titles()).toContain("Work");
  });
});

describe.each(["member", "viewer"] as const)("a %s", (role) => {
  test("sees every set, and no way to start one", async () => {
    await page.open("#/dotfiles", role);

    expect(titles()).toEqual(["Work", "Servers", "devbox"]);
  });

  test.each([
    `#/dotfiles/${WORK}`,
    `#/dotfiles/${WORK}?file=.zshrc`,
    `#/dotfiles/${WORK}/use`,
    `#/dotfiles/${WORK}/changes`,
  ])(
    "sees versions and machines at %s, is told who can do more, and asks for no file",
    async (address) => {
      await page.open(address, role);

      expect(page.said()).toContain("takes the role of owner");
      expect(page.said()).toContain("The branch is purple");
      expect(page.said()).toContain("cloud-2");
      expect(page.find("Make the line")).toEqual([]);
      expect(page.find("Save")).toEqual([]);
      expect(page.asked().map(({ url }) => new URL(url).pathname)).toEqual([
        "/api/dotfiles",
      ]);
    }
  );
});

test.each([
  "#/dotfiles",
  "#/dotfiles/new",
  `#/dotfiles/${WORK}`,
  `#/dotfiles/${WORK}/use`,
  `#/dotfiles/${WORK}/changes`,
  `#/dotfiles/${WORK}/changes?version=11`,
  `#/dotfiles/${WORK}/changes?version=2`,
])("the page at %s has one title for whoever opens it", async (address) => {
  await page.open(address);
  const title = page.main()?.querySelector("h1")?.textContent;

  expect(title).toBeString();
  await page.open(address, "viewer");
  expect(page.main()?.querySelector("h1")?.textContent).toBe(title ?? "");
});

describe("one set", () => {
  test("changes its file by a press on a color, and saves that file alone", async () => {
    const was = await newestOf(WORK);
    await page.open(`#/dotfiles/${WORK}`);
    expect(saveButton()).toBeUndefined();

    await page.press("Branch", 0);
    await page.press("Green");
    expect(page.said()).toContain("1 change not saved");

    await page.press("Save");
    await page.press(`Save version ${was.n + 1}`);

    const [sent] = page.saves();
    expect(sent?.from).toBe(was.n);
    expect(sent?.what).toBe("Changed the prompt");
    expect(
      sent?.files.flatMap(({ path, text }) =>
        text === undefined ? [] : [path]
      )
    ).toEqual([PROMPT]);
    expect(await newestOf(WORK)).toEqual({
      n: was.n + 1,
      what: "Changed the prompt",
    });

    const before = await page.text(WORK, was.n, PROMPT);
    expect(await page.text(WORK, was.n + 1, PROMPT)).toBe(
      before?.replace('style = "purple"', 'style = "green"')
    );
    expect(page.said()).toContain(`Saved as version ${was.n + 1}.`);
    expect(page.said()).not.toContain("not saved");
  });

  test("closes with the way back, and the keyboard is where it was", async () => {
    const at = `#/dotfiles/${SERVERS}`;
    await page.open(at);
    page.main()?.querySelector<HTMLElement>('a[href$="file=.zshrc"]')?.focus();

    await page.open(`${at}?file=.zshrc`);
    expect(document.activeElement?.closest("dialog")).not.toBeNull();

    await page.open(at);
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(document.activeElement?.getAttribute("href")).toBe(
      `${at}?file=.zshrc`
    );
  });

  test("gives the keyboard to the page when the address opened the file and nothing had it before", async () => {
    await page.open(`#/dotfiles/${SERVERS}?file=.zshrc`);
    await page.press("Close");
    await page.follow();

    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(document.activeElement?.id).toBe("content");
  });

  test("keeps what was changed when the hub does not take it, and takes it then", async () => {
    const was = await newestOf(SERVERS);
    await page.open(`#/dotfiles/${SERVERS}?file=.vimrc`);
    await page.write("set number\n");
    await page.press("Save");
    await page.follow();

    page.instead(({ method }) =>
      method === "PUT" ? refusal(503, "The hub is away.") : null
    );
    await page.press(`Save version ${was.n + 1}`);
    expect(page.said()).toContain("The hub is away.");
    expect(page.said()).toContain("1 change not saved");

    page.instead(null);
    await page.press(`Save version ${was.n + 1}`);
    expect(await page.text(SERVERS, was.n + 1, ".vimrc")).toBe("set number\n");
  });

  test("names the file and the line where the hub finds something wrong", async () => {
    const was = await newestOf(SERVERS);
    await page.open(`#/dotfiles/${SERVERS}?file=.tmux.conf`);
    await page.write("a\nb\n");
    await page.press("Save");
    await page.follow();

    page.instead(({ method }) =>
      method === "PUT"
        ? {
            body: JSON.stringify({
              error: "A file cannot be in these dotfiles.",
              troubles: [{ line: 2, path: ".tmux.conf", why: "it is odd" }],
            }),
            status: 422,
          }
        : null
    );
    await page.press(`Save version ${was.n + 1}`);

    expect(page.said()).toContain("~/.tmux.conf, line 2: it is odd.");
    expect(page.find("Open it").at(-1)?.getAttribute("href")).toBe(
      `#/dotfiles/${SERVERS}?file=.tmux.conf`
    );
  });

  test("asks about a line that looks like a secret, and saves once the person says it is none", async () => {
    const was = await newestOf(SERVERS);
    const line = "export API_TOKEN=made-up-words";
    await page.open(`#/dotfiles/${SERVERS}?file=.vimrc`);
    await page.write(`true\n${line}\n`);
    await page.press("Save");
    await page.follow();

    expect(page.said()).toContain("One line looks like a secret");
    expect(page.said()).toContain("~/.vimrc, line 2");
    await page.press(`Save version ${was.n + 1}`);
    expect(page.saves()).toEqual([]);

    await page.press("It is not one");
    await page.press(`Save version ${was.n + 1}`);
    expect(page.saves()[0]?.notSecret).toEqual([{ line: 2, path: ".vimrc" }]);
    expect(await countOf(SERVERS)).toBe(was.n + 1);
  });

  test("keeps what both people changed when somebody else saved first", async () => {
    const was = await newestOf(SERVERS);
    await page.open(`#/dotfiles/${SERVERS}?file=.vimrc`);
    await page.write("mine\n");
    await page.press("Save");
    await page.follow();

    expect(await page.saveAs(SERVERS, ".tmux.conf", "theirs\n")).toBe(200);
    await page.press(`Save version ${was.n + 1}`);
    expect(page.said()).toContain(
      `saved version ${was.n + 1} since you started`
    );
    expect(page.said()).toContain("What you changed is still here.");
    expect(await countOf(SERVERS)).toBe(was.n + 1);

    await page.press("Put mine on top");
    expect(page.said()).not.toContain("since you started");
    await page.press(`Save version ${was.n + 2}`);
    expect(await page.text(SERVERS, was.n + 2, ".vimrc")).toBe("mine\n");
    expect(await page.text(SERVERS, was.n + 2, ".tmux.conf")).toBe("theirs\n");
  });

  test("asks whose stays where both changed the same file", async () => {
    const was = await newestOf(SERVERS);
    await page.open(`#/dotfiles/${SERVERS}?file=.vimrc`);
    await page.write("mine again\n");
    await page.press("Close");
    await page.follow();
    await page.saveAs(SERVERS, ".vimrc", "theirs\n");
    await page.press("Refresh");
    await page.press("Put mine on top");
    expect(page.said()).toContain("You both changed ~/.vimrc. Yours stays.");

    await page.press("Take theirs");
    expect(page.said()).not.toContain("You both changed");
    expect(page.said()).not.toContain("not saved");
    expect(await countOf(SERVERS)).toBe(was.n + 1);
  });

  test("throws nothing away before the person says so", async () => {
    await page.open(`#/dotfiles/${WORK}?file=.vimrc`);
    await page.write("set number\n");
    await page.press("Close");
    await page.follow();
    await page.press("Discard");
    expect(page.said()).toContain("Throw away your 1 change?");
    expect(page.said()).toContain("1 change not saved");

    await page.press("Discard");
    expect(page.said()).not.toContain("not saved");
    expect(page.find("Use on a machine")).toHaveLength(1);
  });

  test("tells of one the hub removed while it was being changed, with a way to keep it", async () => {
    await page.open(`#/dotfiles/${WORK}?file=.vimrc`);
    await page.write("set number\n");
    await page.press("Close");
    await page.follow();
    page.instead(({ url }) =>
      new URL(url).pathname === "/api/dotfiles"
        ? {
            body: JSON.stringify({ canSave: true, machines: [], sets: [] }),
            status: 200,
          }
        : null
    );
    await page.press("Refresh");
    expect(page.said()).toContain("What you changed is still here.");

    await page.press("Keep as new dotfiles");
    expect(location.hash).toBe("#/dotfiles/new");
  });

  test("says why it cannot be drawn when devbox's own cannot be read, and asks again", async () => {
    page.instead(({ url }) =>
      url.includes("/devbox/") ? refusal(500, "The hub is busy.") : null
    );
    await page.open(`#/dotfiles/${WORK}`);
    expect(page.said()).toContain("The hub is busy.");

    page.instead(null);
    await page.press("Try again");
    expect(titles()).toContain("Short commands");
  });
});

describe("a file that would take over the page", () => {
  const EVIL =
    '<img src=x onerror="alert`1`"><a href="javascript:alert`1`">here</a>';

  const PROMPT_FILE = [
    `format = '''[${EVIL}](bold red) $directory$character'''`,
    "[directory]",
    'style = "fg:#ff0000 bg:url(https://example.com/x) red;display:block"',
    "",
  ].join("\n");

  test.each([
    ["#/dotfiles", "<img src=x"],
    [`#/dotfiles/${SERVERS}`, "<img src=x"],
    [`#/dotfiles/${SERVERS}?file=.zshrc`, "alias x="],
    [`#/dotfiles/${SERVERS}/changes`, "<img src=x"],
    [`#/dotfiles/${SERVERS}/changes?since=2`, "<img src=x"],
    [`#/dotfiles/${SERVERS}/use`, "Servers, version"],
  ])("is only words at %s", async (address, words) => {
    const { n } = await newestOf(SERVERS);
    const zshrc = (await page.text(SERVERS, n, ".zshrc")) ?? "";

    await page.saveAs(SERVERS, PROMPT, PROMPT_FILE, EVIL);
    await page.saveAs(SERVERS, "AGENTS.md", `- ${EVIL}\n`, EVIL);
    await page.saveAs(SERVERS, ".zshrc", `${zshrc}alias x="${EVIL}"\n`, EVIL);

    await page.open(address);
    const drawn = page.main();
    const styles = [...(drawn?.querySelectorAll("[style]") ?? [])];

    expect(await page.text(SERVERS, await countOf(SERVERS), PROMPT)).toBe(
      PROMPT_FILE
    );
    expect(page.said()).toContain(words);
    expect(drawn?.querySelectorAll("img, script, [onerror]")).toHaveLength(0);
    expect(drawn?.querySelectorAll('[href^="javascript"]')).toHaveLength(0);
    expect(
      styles.filter((each) =>
        /url|display/u.test(each.getAttribute("style") ?? "")
      )
    ).toEqual([]);
  });
});

describe("the line for a machine", () => {
  test("is made by a press and no sooner, and says so once a machine has it", async () => {
    await page.open(`#/dotfiles/${WORK}/use`);
    expect(page.asked().every(({ method }) => method === "GET")).toBe(true);
    expect(codeIn()).toBe("");

    await page.press("Make the line");
    expect(page.said()).toContain(
      "devbox dotfiles use https://hub.example.com"
    );
    expect(page.said()).toContain("Works once, for");

    await page.take(codeIn(), "laptop");
    await page.press("Refresh");
    expect(page.said()).toContain("laptop has Work, version");
    expect(codeIn()).toBe("");
    expect(page.find("Make another")).toHaveLength(1);
  });

  test("says that a machine took the code, before it has the files", async () => {
    const { n } = await newestOf(WORK);
    await page.open(`#/dotfiles/${WORK}/use`);
    await page.press("Make the line");

    page.wrote([
      change(9, {
        about: { dotfiles: "Work", on: "edge-9", version: String(n) },
        action: "take-dotfiles",
        machine: null,
      }),
    ]);
    await page.press("Refresh");
    expect(page.said()).toContain("edge-9 took the code");
    expect(codeIn()).toBe("");
  });

  test("stays the line of its own version when another is saved", async () => {
    const { n } = await newestOf(WORK);
    await page.open(`#/dotfiles/${WORK}/use`);
    await page.press("Make the line");
    const code = codeIn();

    await page.saveAs(WORK, ".vimrc", `" ${n}\n`);
    await page.press("Refresh");
    expect(codeIn()).toBe(code);
    expect(page.said()).toContain(`Work, version ${n}`);
    expect(page.said()).toContain(`Version ${n + 1} is the newest.`);

    await page.press("Use that one");
    expect(location.hash).toBe(`#/dotfiles/${WORK}/use?version=${n + 1}`);
    await page.follow();
    expect(codeIn()).toBe("");
    expect(page.said()).toContain(`Work, version ${n + 1}`);
  });

  test("says why the hub gives no code", async () => {
    await page.open(`#/dotfiles/${WORK}/use`);
    page.instead(({ method }) =>
      method === "POST" ? refusal(429, "Too many codes. Wait a minute.") : null
    );
    await page.press("Make the line");

    expect(page.said()).toContain("Too many codes. Wait a minute.");
    expect(page.find("Make the line")).toHaveLength(1);
  });

  test("goes nowhere for a set that is not saved", async () => {
    await page.open("#/dotfiles/new/use");

    expect(page.main()?.querySelector("h1")?.textContent).toBe(
      "No such dotfiles"
    );
  });
});

describe("the versions of a set", () => {
  test("open to what each changed, line by line", async () => {
    await page.open(`#/dotfiles/${WORK}/changes?version=12`);

    expect(page.said()).toContain("What changed since version 11");
    expect(page.said()).toContain('style = "bright-black"');
    expect(page.said()).toContain('style = "purple"');
    expect(page.said()).not.toContain("alias gs");
  });

  test("go back by a new version, which has what the old one had", async () => {
    const was = await newestOf(WORK);
    await page.open(`#/dotfiles/${WORK}/changes?version=11`);
    await page.press("Go back to version 11");
    expect(page.said()).toContain(`as version ${was.n + 1}?`);
    expect(await countOf(WORK)).toBe(was.n);

    await page.press("Go back");
    expect(await newestOf(WORK)).toEqual({
      n: was.n + 1,
      what: "Back to version 11",
    });
    expect(await page.text(WORK, was.n + 1, PROMPT)).toBe(
      await page.text(WORK, 11, PROMPT)
    );
    expect(location.hash).toBe(`#/dotfiles/${WORK}`);
  });

  test("say so where the hub has no such version", async () => {
    await page.open(`#/dotfiles/${WORK}/changes?version=2`);

    expect(page.main()?.querySelector("h1")?.textContent).toBe(
      "No such version"
    );
    expect(page.said()).toContain("This hub has no version 2 of Work.");
  });

  test.each([
    ["#/dotfiles/new", "New dotfiles"],
    ["#/dotfiles/0000deadbeef", "No such dotfiles"],
  ])("have a title at %s, where there is nothing", async (at, title) => {
    await page.open(at);

    expect(page.main()?.querySelector("h1")?.textContent).toBe(title);
    expect(page.said()).toContain("See all dotfiles");
  });
});

describe("what a set adds to a machine", () => {
  test("stays in it when a person changes a file, though the page does not show it", async () => {
    const { n } = await newestOf(WORK);
    const { agents, skills, tools } = await page.whole(WORK, n);
    expect([agents, skills, tools].map(({ length }) => length > 0)).toEqual([
      true,
      true,
      true,
    ]);

    await page.open(`#/dotfiles/${WORK}?file=.vimrc`);
    await page.write("set number\n");
    await page.press("Save");
    await page.follow();
    await page.press(`Save version ${n + 1}`);
    expect(await page.whole(WORK, n + 1)).toMatchObject({
      agents,
      skills,
      tools,
    });
  });

  test("is a short command, on a line of its own in .zshrc", async () => {
    const was = await newestOf(SERVERS);
    const zshrc = await page.text(SERVERS, was.n, ".zshrc");
    await page.open(`#/dotfiles/${SERVERS}`);
    await page.press("Add", 0);
    await page.type("You type", "gc", -1);
    await page.type("It runs", "git commit");
    await page.press("Add", 1);
    await page.press("Save");
    await page.press(`Save version ${was.n + 1}`);

    const now = await page.text(SERVERS, was.n + 1, ".zshrc");
    expect(now?.split("\n")).toContain("alias gc='git commit'");
    expect(now?.replace("alias gc='git commit'\n", "")).toBe(zshrc);
  });
});
