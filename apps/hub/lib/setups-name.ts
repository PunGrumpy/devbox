import { DEVBOX_ID } from "@/lib/dotfiles";

import {
  isSameName,
  nameTrouble,
} from "../../../packages/machine/src/dotfiles";
import type { Setup } from "../../../packages/machine/src/setup";

/** What a person typed as the name of a setup, as the hub is asked to keep it. */
export const nameToAsk = (typed: string) => typed.trim();

/** Why the setup `id` cannot be called `typed`, or undefined when it can. A new one has the id null. */
export const nameWhyNot = (
  typed: string,
  id: string | null,
  setups: readonly Pick<Setup, "id" | "name">[]
) => {
  const name = nameToAsk(typed);

  if (name === "") {
    return "Give it a name.";
  }

  const why = nameTrouble(name);

  if (why !== null) {
    return `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;
  }

  if (isSameName(name, DEVBOX_ID)) {
    return "The files every machine starts with have that name.";
  }

  return setups.some((setup) => setup.id !== id && isSameName(setup.name, name))
    ? "This hub has a setup with that name already."
    : undefined;
};

const FIRST_NAME = "Everyday";

/** A name no other setup has, for a person to change. */
export const freeName = (setups: readonly Pick<Setup, "id" | "name">[]) => {
  let at = 1;
  let name = FIRST_NAME;

  while (nameWhyNot(name, null, setups) !== undefined) {
    at += 1;
    name = `${FIRST_NAME} ${at}`;
  }

  return name;
};
