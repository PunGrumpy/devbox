/** The name in what was `typed`, in lowercase and with a hyphen for each space, as a machine takes it. */
export const nameIn = (typed: string) =>
  typed.trim().toLowerCase().replaceAll(/\s+/gu, "-");
