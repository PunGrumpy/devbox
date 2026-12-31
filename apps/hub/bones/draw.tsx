import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { sketchOf } from "@/lib/bones";

import { eveningZone } from "../dev/evening";
import { bonesOf } from "./bone";
import { DRAWN } from "./pages";

type Data = keyof typeof DRAWN;

const HERE = path.join(import.meta.dir, "..");
const OUT = path.join(HERE, "public/bones");
const CLASS = /\.[a-z][\w-]*/gu;
const NOT_OF_A_PAGE = new Set(["app/globals.css", "components/look.css"]);

const NOT_DRAWN =
  /\/(?:world\/(?:boxes|hq|launch|market)\/index\.ts|components\/topology\.tsx)$/u;

const ROOM_PX = 1164;
const LOOK_MS = 20;
const LOOKS = 500;
const STILL = 3;
const AT_ONCE = 14;

const startHub = async () => {
  const hub = Bun.spawn(
    [process.execPath, path.join(HERE, "dev/fake-hub.ts")],
    {
      env: { ...process.env, FAKE_HUB_PORT: "0" },
      stderr: "inherit",
      stdout: "pipe",
    }
  );

  process.once("exit", () => {
    hub.kill();
  });

  for await (const chunk of hub.stdout) {
    const url = /http:\/\/\S+/u.exec(new TextDecoder().decode(chunk))?.[0];

    if (url !== undefined) {
      return url;
    }
  }

  throw new Error("The fake hub did not start.");
};

const sheetOf = async (file: string) => {
  const text = await Bun.file(file).text();

  return { file, names: new Set(text.match(CLASS)) };
};

const sheetsHere = async () => {
  const files = [...new Bun.Glob("{app,components}/*.css").scanSync(HERE)];

  return await Promise.all(
    files.flatMap((file) =>
      NOT_OF_A_PAGE.has(file) ? [] : [sheetOf(path.join(HERE, file))]
    )
  );
};

const rulesFor = async (
  blocks: string,
  sheets: Awaited<ReturnType<typeof sheetsHere>>
) => {
  const worn = new Set(
    (blocks.match(/class="[^"]*"/gu) ?? []).flatMap((each) =>
      each.slice(7, -1).split(" ")
    )
  );

  const entrypoints = sheets.flatMap(({ file, names }) =>
    [...worn].some((name) => names.has(`.${name}`)) ? [file] : []
  );

  if (entrypoints.length === 0) {
    return "";
  }

  const { outputs } = await Bun.build({ entrypoints, minify: true });

  const rules = await Promise.all(
    outputs.map(async (each) => await each.text())
  );

  return `<style>${rules.join("")}</style>`;
};

const isComing = (page: Element) =>
  page.querySelector("[aria-busy=true], .skeleton") !== null &&
  page.querySelector(".topology-bones") === null;

const settled: (
  at: string,
  last?: string,
  still?: number,
  looks?: number
) => Promise<Element> = async (at, last = "", still = 0, looks = LOOKS) => {
  if (looks === 0) {
    throw new Error(`The page at #/${at} did not come to rest.`);
  }

  await Bun.sleep(LOOK_MS);
  const page = document.querySelector("main#content");
  const now = page?.outerHTML.replaceAll(/\d/gu, "0") ?? "";

  if (page === null || now !== last || isComing(page)) {
    return await settled(at, now, 0, looks - 1);
  }

  return still === STILL ? page : await settled(at, now, still + 1, looks - 1);
};

const sheets = sheetsHere();

const keep = async (at: string) => {
  const sketch = sketchOf(at);

  if (sketch === null) {
    throw new Error(`The page at #/${at} has no name to keep it by.`);
  }

  window.location.hash = `#/${at}`;
  window.dispatchEvent(new Event("hashchange"));
  const page = await settled(at);
  const file = path.join(OUT, `${sketch}.txt`);

  await mkdir(path.dirname(file), { recursive: true });

  const blocks = [page.firstElementChild, page.lastElementChild]
    .map((part) => (part === null ? "" : bonesOf(part)))
    .join("");

  await writeFile(file, (await rulesFor(blocks, await sheets)) + blocks);
};

const keepAll = async (addresses: readonly string[]) => {
  const [first, ...rest] = addresses;

  if (first !== undefined) {
    await keep(first);
    await keepAll(rest);
  }
};

const draw = async (hub: string, data: Data, addresses: readonly string[]) => {
  const request = globalThis.fetch;

  GlobalRegistrator.register({ height: 900, url: `${hub}/`, width: 1440 });

  Object.assign(globalThis, {
    fetch: async (to: string, init: RequestInit = {}) =>
      await request(new URL(to, hub), {
        body: init.body,
        headers: {
          ...Object.fromEntries(new Headers(init.headers)),
          cookie: `devbox-data=${data}`,
        },
        method: init.method,
      }),
  });

  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    get(this: HTMLElement) {
      return this.matches(".factory-gauge") ? ROOM_PX : 0;
    },
  });

  Bun.plugin({
    name: "no picture",
    setup: (build) => {
      build.onLoad({ filter: NOT_DRAWN }, () => ({
        contents: "await new Promise(() => {});",
        loader: "ts",
      }));
    },
  });

  const [{ createRoot }, { Hub }] = await Promise.all([
    import("react-dom/client"),
    import("@/components/hub"),
  ]);

  const host = document.createElement("div");

  document.body.append(host);
  createRoot(host).render(<Hub />);
  await keepAll(addresses);
};

const drawApart = async (hub: string, data: string, from: number) => {
  const part = Bun.spawn(
    [process.execPath, import.meta.path, hub, data, String(from)],
    {
      cwd: HERE,
      env: { ...process.env, TZ: eveningZone() },
      stderr: "inherit",
      stdout: "ignore",
    }
  );

  return await part.exited;
};

const isData = (word: string): word is Data => Object.hasOwn(DRAWN, word);

const [hub, data = "", from = "0"] = process.argv.slice(2);

if (hub === undefined) {
  const url = await startHub();

  const codes = await Promise.all(
    Object.entries(DRAWN).flatMap(([each, addresses]) =>
      Array.from(
        { length: Math.ceil(addresses.length / AT_ONCE) },
        async (_, at) => await drawApart(url, each, at * AT_ONCE)
      )
    )
  );

  process.exit(Math.max(...codes));
}

if (isData(data)) {
  const at = Number(from);

  await draw(hub, data, DRAWN[data].slice(at, at + AT_ONCE));
  process.exit(0);
}
