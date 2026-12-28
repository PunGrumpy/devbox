/** A refusal as the hub writes it, with why in `error`. */
export const refuse = (status: number, error: string) =>
  Response.json({ error }, { status });
