const THAI = /\p{Script=Thai}/u;
const LONGEST_MS = 3000;

const loaded = new Map<string, Promise<void>>();

const add = async (family: string, address: URL) => {
  const face = new FontFace(family, `url(${address.href}) format("woff2")`);

  document.fonts.add(await face.load());
};

const load = async (family: string, address: URL) => {
  const late = Promise.withResolvers<undefined>();
  const timer = setTimeout(late.resolve, LONGEST_MS);

  await Promise.race([
    Promise.allSettled([add(family, address)]),
    late.promise,
  ]);
  clearTimeout(timer);
};

const loadOnce = async (family: string, address: URL) => {
  const loading = loaded.get(address.href) ?? load(family, address);

  loaded.set(address.href, loading);
  await loading;
};

/** A font a sign is written in: the name it is used by, and where it is. */
export type FontFile = readonly [family: string, address: URL];

/**
 * Waits until `texts` can be written on signs in the fonts of `own`. Those of `thai` come only once a text
 * has a Thai letter. A font that does not come, or not in 3 seconds, is no reason to have no world: its
 * signs are then in the font of the browser. One that comes later is for the signs made from then on.
 */
export const loadFonts = async (
  { own, thai }: Readonly<Record<"own" | "thai", readonly FontFile[]>>,
  texts: readonly string[]
) => {
  const hasThai = texts.some((text) => THAI.test(text));

  await Promise.all(
    (hasThai ? [...own, ...thai] : own).map(async ([family, address]) => {
      await loadOnce(family, address);
    })
  );
};
