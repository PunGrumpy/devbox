/** The three hands the signs are written in, each with what a browser has where a letter is missing. */
export const FONTS = {
  brush: '"Market Brush", "Market Sign", sans-serif',
  hand: '"Market Hand", "Market Sign", sans-serif',
  sign: '"Market Sign", system-ui, sans-serif',
};

const THAI = /\p{Script=Thai}/u;

const loaded = new Map<string, Promise<void>>();

const add = async (family: string, address: URL) => {
  const face = new FontFace(family, `url(${address.href}) format("woff2")`);

  document.fonts.add(await face.load());
};

const load = async (family: string, address: URL) => {
  await Promise.allSettled([add(family, address)]);
};

const loadOnce = async (family: string, address: URL) => {
  const loading = loaded.get(address.href) ?? load(family, address);

  loaded.set(address.href, loading);
  await loading;
};

type File = readonly [family: string, address: URL];

const OWN: readonly File[] = [
  ["Market Sign", new URL("fonts/sign.woff2", import.meta.url)],
  ["Market Brush", new URL("fonts/brush.woff2", import.meta.url)],
  ["Market Hand", new URL("fonts/hand.woff2", import.meta.url)],
];

const ALL_THAI: readonly File[] = [
  ["Market Sign", new URL("fonts/sign-thai.woff2", import.meta.url)],
];

/**
 * Waits until `texts` can be written on signs. All of Thai comes only once a text has a Thai letter. A
 * font that does not come is no reason to have no market: its signs are then in the font of the browser.
 */
export const loadFonts = async (texts: readonly string[]) => {
  const hasThai = texts.some((text) => THAI.test(text));
  const files = hasThai ? [...OWN, ...ALL_THAI] : OWN;

  await Promise.all(
    files.map(async ([family, address]) => {
      await loadOnce(family, address);
    })
  );
};
