const WHOLE = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

/** A count as the page writes it, with a comma between thousands: `1,284`. */
export const countText = (count: number) => WHOLE.format(count);

export const msText = (ms: number) => `${countText(ms)} ms`;

/** `names` as running words, such as `docs, api and shop`. */
export const listed = (names: readonly string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** `names` as a choice in a sentence, such as "a, b or c". */
export const either = (names: readonly string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
