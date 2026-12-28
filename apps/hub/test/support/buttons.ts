import { settledStep } from "./step";

/** The button a screen reader calls `name`. */
export const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name
  );

export const press = async (name: string) => {
  await settledStep(() => {
    button(name)?.focus();
    button(name)?.click();
  });
  await settledStep();
};

export const question = () => document.querySelector("[role=dialog]");

/** Presses the last button of the question that is open, which does what it asks about. */
export const agree = async () => {
  await settledStep(() => {
    [...(question()?.querySelectorAll("button") ?? [])].at(-1)?.click();
  });
  await settledStep();
};
