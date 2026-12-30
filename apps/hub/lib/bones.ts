import { MARKET_SHOWS } from "@/lib/market-ids";

const NAME = "(?!new(?:/|$))[^/]+";
const SHOWS = MARKET_SHOWS.map(({ key }) => key).join("|");

const RULES = [
  [String.raw`\?.*|/$`, ""],
  ["^dotfiles$", "setups"],
  ["^dotfiles/([^/]+)", "setups/$1/files"],
  [`^(projects|databases)/${NAME}/[^/]+`, "$1/one"],
  [`^(machines|setups)/${NAME}`, "$1/one"],
  [`^(marketplace)/(?!(?:${SHOWS})$).+`, "$1/one"],
  ["^(topology)/.+", "$1"],
  ["^$", "overview"],
] as const;

/**
 * The file in `public/bones` that has the blocks of the page at `path`, an address without its `#/`.
 * It ends in `.txt`, since Cloudflare sends a request for one in `.html` to another address first.
 */
export const sketchOf = (path: string) => {
  let sketch = path;

  for (const [from, to] of RULES) {
    sketch = sketch.replace(new RegExp(from, "u"), to);
  }

  return sketch;
};

const kept = new Map<string, Promise<string>>();

const ask = async (sketch: string) => {
  const response = await fetch(`/bones/${sketch}.txt`);

  if (!response.ok) {
    throw new Error(`No blocks for ${sketch}`);
  }

  return await response.text();
};

const bonesFor = async (sketch: string) => {
  const asked = kept.get(sketch) ?? ask(sketch);
  kept.set(sketch, asked);

  try {
    return await asked;
  } catch {
    kept.delete(sketch);

    return "";
  }
};

const PARTS = {
  all: (blocks: DocumentFragment) => blocks,
  "under the bar": (blocks: DocumentFragment) => blocks.lastElementChild,
  "under the tabs": (blocks: DocumentFragment) =>
    blocks.querySelector("[role=tabpanel]"),
};

export type Part = keyof typeof PARTS;

const STATE = String.raw`\?state=([a-z]+)`;

const choose = (place: HTMLElement, path: string) => {
  const state = new RegExp(STATE, "u").exec(path)?.[1];

  if (state !== undefined) {
    for (const tab of place.querySelectorAll<HTMLElement>("[data-tab]")) {
      tab.toggleAttribute("data-chosen", tab.dataset.tab === state);
    }
  }
};

/**
 * Puts the blocks of the page at `path` in `place`, unless they are there or another page's were asked
 * for since. `part` is what of the page they are for, where the rest of it is there already.
 */
export const putBones = async (
  place: HTMLElement,
  path: string,
  part: Part
) => {
  const sketch = sketchOf(path);

  if (place.dataset.of === sketch) {
    return;
  }

  place.dataset.of = sketch;
  place.replaceChildren();
  const html = await bonesFor(sketch);

  if (html === "" || place.dataset.of !== sketch) {
    return;
  }

  const blocks = document.createRange().createContextualFragment(html);
  const shown = PARTS[part](blocks)?.childNodes ?? [];

  place.replaceChildren(...blocks.querySelectorAll("style"), ...shown);
  choose(place, path);
};

/**
 * Does the same before the page's own code is here, so that a cold open shows the page it opens and
 * not an empty sheet. It leaves its mark in `data-of`, where {@link putBones} finds it.
 */
export const SET_BONES = `{const place=document.querySelector("[data-bones]"),at=location.hash.replace(/^#\\/?/u,""),of=${JSON.stringify(RULES)}.reduce((path,[from,to])=>path.replace(new RegExp(from,"u"),to),at),state=/${STATE}/u.exec(at)?.[1];if(place){place.dataset.of=of;fetch("/bones/"+of+".txt").then(async got=>{if(!got.ok)return;const html=await got.text();if(place.dataset.of!==of)return;place.replaceChildren(document.createRange().createContextualFragment(html));if(state)for(const tab of place.querySelectorAll("[data-tab]"))tab.toggleAttribute("data-chosen",tab.dataset.tab===state)}).catch(()=>{})}}`;
