const WHOLE = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

/** A count as the page writes it, with a comma between thousands: `1,284`. */
export const countText = (count: number) => WHOLE.format(count);

export const msText = (ms: number) => `${countText(ms)} ms`;
