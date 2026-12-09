import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, useState } from "react";
import type { Root } from "react-dom/client";

import { Skills } from "@/components/skills";
import {
  installsWords,
  searchSkills,
  SearchFailedError,
  typedRef,
} from "@/lib/skill-search";
import { skillRefOf, toggledRef } from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";
import { getHubState } from "@/lib/store";

const PAUSE_MS = 320;

const refOf = (text: string) => {
  const ref = skillRefOf(text);

  if (ref === null) {
    throw new Error(`${text} is not a ref`);
  }

  return ref;
};

const FOUND = {
  grill: [{ installs: 3120, ref: "acme-tools/agent-skills@grill-me" }],
  turbo: [
    { installs: 96_303, ref: "vercel/turborepo@turborepo" },
    { installs: 1, ref: "acme-tools/turbo-kit" },
  ],
};

interface Answer {
  readonly status: number;
  readonly body: string;
}

interface HubAnswer {
  readonly error?: string;
  readonly found?: readonly never[];
  readonly skills?: readonly { installs: number; ref: string }[];
}

const answered = (body: HubAnswer, status = 200) =>
  ({ body: JSON.stringify(body), status }) satisfies Answer;

const NOTHING = answered({ skills: [] });

let asked: string[] = [];
let answers = new Map<string, Promise<Answer>>();
let root: Root | null = null;
let submitted = 0;

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

const pause = async () => {
  await act(async () => {
    await Bun.sleep(PAUSE_MS);
  });
};

interface HarnessProps {
  fleet: readonly SkillRef[];
  ticked: readonly SkillRef[];
}

const Harness = ({ fleet, ticked }: HarnessProps) => {
  const [chosen, setChosen] = useState(ticked);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submitted += 1;
      }}
    >
      <Skills
        fleet={fleet}
        on={chosen}
        onToggle={(ref) => {
          setChosen((was) => toggledRef(was, ref));
        }}
        started={[]}
      />
      <output>{chosen.join(" ")}</output>
    </form>
  );
};

beforeAll(() => {
  GlobalRegistrator.register({
    settings: {
      fetch: {
        interceptor: {
          beforeAsyncRequest: async ({ request, window }) => {
            const url = new URL(request.url);
            const answer = answers.get(url.searchParams.get("q") ?? "");

            asked.push(`${url.pathname}${url.search}`);

            const { body, status } = await (answer ?? NOTHING);

            return new window.Response(body, {
              headers: { "content-type": "application/json" },
              status,
            });
          },
        },
      },
    },
    url: "https://hub.example.com/",
  });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();
  asked = [];
  answers = new Map();
  submitted = 0;
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const show = async (
  fleet: readonly SkillRef[] = [],
  ticked: readonly SkillRef[] = []
) => {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(<Harness fleet={fleet} ticked={ticked} />);
  });
};

const chosen = () => document.querySelector("output")?.textContent ?? "";

const field = () => {
  const found = document.querySelector<HTMLInputElement>('[role="combobox"]');

  if (found === null) {
    throw new Error("no search field");
  }

  return found;
};

const type = async (text: string) => {
  await step(() => {
    const input = field();

    input.focus();
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const press = async (key: string) => {
  await step(() => {
    field().dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
    );
  });
};

const options = () =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].map(
    ({ textContent }) => textContent
  );

const option = (text: string) => {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find(({ textContent }) => textContent.startsWith(text));

  if (found === undefined) {
    throw new Error(`no option ${text} among ${options().join(" | ")}`);
  }

  return found;
};

const pick = async (text: string) => {
  const row = option(text);

  await step(() => {
    row.click();
  });
};

const said = () =>
  document.querySelector('[aria-live="polite"]')?.textContent ?? "";

const toggles = () =>
  [...document.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")].map(
    (button) => `${button.textContent}:${button.getAttribute("aria-pressed")}`
  );

describe("what the page asks the hub for a search", () => {
  test("asks /api/skills with the trimmed text and keeps each result that is a ref", async () => {
    answers.set(
      "turbo",
      Promise.resolve(
        answered({
          skills: [
            { installs: 5, ref: "vercel/turborepo@turborepo" },
            { installs: 2, ref: "not a ref" },
          ],
        })
      )
    );

    const found = await searchSkills("  turbo  ", AbortSignal.timeout(1000));

    expect(asked).toEqual(["/api/skills?q=turbo"]);
    expect(found).toEqual([
      { installs: 5, ref: refOf("vercel/turborepo@turborepo") },
    ]);
  });

  test.each(["a", " a ", "x".repeat(65)])(
    "asks nothing for %p, which the hub would refuse",
    async (text) => {
      const found = await searchSkills(text, AbortSignal.timeout(1000));

      expect([found, asked]).toEqual([[], []]);
    }
  );

  test.each([
    [401, {}, true],
    [502, { error: "skills.sh did not answer the search." }, false],
    [200, { found: [] }, false],
  ])(
    "fails for a %d answer, saying whether the session ended",
    async (status, body, signedOut) => {
      answers.set("turbo", Promise.resolve(answered(body, status)));

      const search = searchSkills("turbo", AbortSignal.timeout(1000));

      expect(search).rejects.toBeInstanceOf(SearchFailedError);
      expect(search).rejects.toMatchObject({ signedOut });
      await search.catch(() => null);
    }
  );

  test.each([
    [96_303, "96k installs"],
    [3120, "3.1k installs"],
    [1_200_000, "1.2m installs"],
    [1, "1 install"],
    [0, "0 installs"],
  ])("counts %d installs as %p", (installs, words) => {
    expect(installsWords(installs)).toBe(words);
  });

  test.each([
    [" vercel/turborepo ", "vercel/turborepo"],
    ["acme/kit@lint", "acme/kit@lint"],
    ["turbo", null],
    ["acme/..", null],
  ])("reads %p as the typed ref %p", (text, ref) => {
    expect(typedRef(text)).toBe(ref === null ? null : refOf(ref));
  });
});

describe("the field that finds skills", () => {
  test("asks once typing pauses, and lists each skill with its repo and installs", async () => {
    answers.set("turbo", Promise.resolve(answered({ skills: FOUND.turbo })));
    await show();

    await type("t");
    await pause();

    expect(asked).toEqual([]);

    await type("turbo");

    expect(asked).toEqual([]);

    await pause();

    expect(asked).toEqual(["/api/skills?q=turbo"]);
    expect(options()).toEqual([
      "turborepo vercel/turborepo96k installs",
      "Every skill acme-tools/turbo-kit1 install",
    ]);
  });

  test("picking a result ticks it, says so, empties the field and keeps focus in it", async () => {
    answers.set("turbo", Promise.resolve(answered({ skills: FOUND.turbo })));
    await show();

    await type("turbo");
    await pause();
    await pick("turborepo");

    expect(chosen()).toBe("vercel/turborepo@turborepo");
    expect(said()).toBe("Added turborepo from vercel/turborepo");
    expect(field().value).toBe("");
    expect(document.activeElement).toBe(field());
    expect(toggles()).toEqual(["turborepo from vercel/turborepo:true"]);
    expect(submitted).toBe(0);
  });

  test("stops saying what was added once the field is typed in again", async () => {
    answers.set("turbo", Promise.resolve(answered({ skills: FOUND.turbo })));
    await show();

    await type("turbo");
    await pause();
    await pick("turborepo");
    await type("t");

    expect(said()).toBe("");
  });

  test("Enter picks the first result and submits nothing", async () => {
    answers.set("turbo", Promise.resolve(answered({ skills: FOUND.turbo })));
    await show();

    await type("turbo");
    await pause();
    await press("Enter");

    expect(chosen()).toBe("vercel/turborepo@turborepo");
    expect(submitted).toBe(0);
  });

  test("a found skill keeps its row after it is unticked", async () => {
    answers.set("grill", Promise.resolve(answered({ skills: FOUND.grill })));
    await show();

    await type("grill");
    await pause();
    await pick("grill-me");

    const button = document.querySelector<HTMLButtonElement>(
      "button[aria-pressed]"
    );

    await step(() => {
      button?.click();
    });

    expect(chosen()).toBe("");
    expect(toggles()).toEqual(["grill-me from acme-tools/agent-skills:false"]);
  });

  test("a result already ticked shows a check, and picking it changes nothing", async () => {
    answers.set("turbo", Promise.resolve(answered({ skills: FOUND.turbo })));
    const ticked = [refOf("vercel/turborepo")];
    await show(ticked, ticked);

    await type("turbo");
    await pause();

    expect(
      option("turborepo").querySelector('[aria-label="Added"]')
    ).not.toBeNull();

    await pick("turborepo");

    expect(chosen()).toBe("vercel/turborepo");
  });

  test("offers a typed ref first, and adds it while skills.sh is not answering", async () => {
    answers.set(
      "acme/kit@lint",
      Promise.resolve(
        answered({ error: "skills.sh did not answer the search." }, 502)
      )
    );
    await show();

    await type("acme/kit@lint");

    expect(options()[0]).toBe("Add lint from acme/kit");

    await pause();

    expect(document.body.textContent).toContain(
      "skills.sh is not answering. Name a skill as owner/repo or owner/repo@skill."
    );

    await pick("Add lint from acme/kit");

    expect(chosen()).toBe("acme/kit@lint");
    expect(said()).toBe("Added lint from acme/kit");
  });

  test("offers every skill in a typed repo", async () => {
    await show();

    await type("vercel/turborepo");

    expect(options()[0]).toBe("Add every skill in vercel/turborepo");
  });

  test("says when nothing matches", async () => {
    await show();

    await type("zzz");
    await pause();

    expect(document.body.textContent).toContain(
      'No skill matches "zzz". Name one as owner/repo or owner/repo@skill.'
    );
  });

  test("says it is searching until the answer comes", async () => {
    const turbo = Promise.withResolvers<Answer>();

    answers.set("turbo", turbo.promise);
    await show();

    await type("turbo");
    await pause();

    expect(document.body.textContent).toContain("Searching skills.sh…");

    await step(() => {
      turbo.resolve(answered({ skills: FOUND.turbo }));
    });

    expect(document.body.textContent).not.toContain("Searching skills.sh…");
  });

  test("a late answer never replaces a newer one", async () => {
    const turbo = Promise.withResolvers<Answer>();

    answers.set("turbo", turbo.promise);
    answers.set("grill", Promise.resolve(answered({ skills: FOUND.grill })));
    await show();

    await type("turbo");
    await pause();
    await type("grill");
    await pause();

    await step(() => {
      turbo.resolve(answered({ skills: FOUND.turbo }));
    });

    expect(asked).toEqual(["/api/skills?q=turbo", "/api/skills?q=grill"]);
    expect(options()).toEqual([
      "grill-me acme-tools/agent-skills3.1k installs",
    ]);
  });

  test("an ended session signs the page out", async () => {
    answers.set("turbo", Promise.resolve(answered({}, 401)));
    await show();

    await type("turbo");
    await pause();

    expect(getHubState().status).toBe("signed-out");
  });
});
