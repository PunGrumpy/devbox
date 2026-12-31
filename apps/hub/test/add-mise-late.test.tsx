import { afterAll, beforeAll, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { AddThings } from "@/components/add-things";
import { lend } from "@/components/has-hub";
import { HUB_PARTS } from "@/components/hub-parts";
import { createPart } from "@/lib/part";

import { button } from "./support/buttons";
import { machine } from "./support/machine";
import { settle, step } from "./support/step";
import { toolOf } from "./support/tools";
import { typeIn } from "./support/type-in";

let arrives = Promise.withResolvers<null>();

GlobalRegistrator.register({ url: "https://hub.example.com/" });

const { createRoot } = await import("react-dom/client");

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  lend({
    ...HUB_PARTS,
    createPart: (load) =>
      createPart(async () => {
        await arrives.promise;

        return await load();
      }),
  });
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const LAPTOP = machine("laptop", {
  chosen: { agents: [], apps: [], skills: [], tools: [] },
  installed: { agents: [], tools: ["go", "jq"].map(toolOf) },
});

const nothing = () => null;

const said = () => document.querySelector("dialog")?.textContent ?? "";

const names = () =>
  [...document.querySelectorAll<HTMLElement>("li[data-row]")].map(
    ({ dataset }) => dataset.row
  );

const type = async (text: string) => {
  await step(() => {
    typeIn(document.querySelector("dialog input"), text);
  });
};

test("Add works without the tools mise knows, says so, and has them by a press", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);

  document.body.append(host);
  await step(() => {
    root.render(
      <AddThings
        foot={nothing}
        label="On your other machines"
        machines={[LAPTOP]}
        onClose={() => {
          nothing();
        }}
        onPick={() => {
          nothing();
        }}
        picked={[]}
        place={{
          kinds: ["agent", "app", "tool"],
          machine: "desk",
          name: "desk",
          others: { behind: null, chosen: [] },
          things: [],
        }}
        title="Add to desk"
      />
    );
  });
  await settle();

  expect(names()).toEqual(["tool/go"]);
  expect(said()).not.toContain("have nothing more");

  await type("jq");

  expect(said()).toContain("Loading the tools mise knows…");

  await step(() => {
    arrives.reject(new Error("no such file"));
  });
  await settle();

  expect(said()).toContain("The list of the tools mise knows did not load");
  expect(names()).toEqual([]);

  await type("go");

  expect(names()[0]).toBe("tool/go");

  await type("jq");
  arrives = Promise.withResolvers<null>();
  arrives.resolve(null);
  await step(() => {
    button("Load it again")?.click();
  });
  await settle();

  expect(names()[0]).toBe("tool/jq");
  expect(said()).toContain("on laptop");
  expect(said()).not.toContain("did not load");

  await step(() => {
    root.unmount();
  });
});
