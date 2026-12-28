import { afterAll } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { settle, settledStep } from "./step";

interface Sent {
  method: string;
  path: string;
}

/** Opens a window whose hub keeps each request until `answer` gives it a status. */
export const heldHub = () => {
  const sent: Sent[] = [];
  const replies: ((status: number) => void)[] = [];

  GlobalRegistrator.register({
    settings: {
      fetch: {
        interceptor: {
          beforeAsyncRequest: async ({ request, window }) => {
            const { promise, resolve } = Promise.withResolvers<number>();

            sent.push({
              method: request.method,
              path: new URL(request.url).pathname,
            });
            replies.push(resolve);

            return new window.Response("{}", {
              headers: { "content-type": "application/json" },
              status: await promise,
            });
          },
        },
      },
    },
    url: "https://hub.example.com/",
  });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

  afterAll(async () => {
    await GlobalRegistrator.unregister();
  });

  const answer = (status: number) => {
    for (const reply of replies.splice(0)) {
      reply(status);
    }
  };

  return { answer, replies, sent };
};

export const buttonsNamed = (name: string) =>
  [...document.querySelectorAll("button")].filter(
    (button) => button.textContent === name
  );

export const buttonNamed = (name: string) => {
  const [found] = buttonsNamed(name);

  if (found === undefined) {
    throw new Error(`no ${name} button`);
  }

  return found;
};

export const pageText = () => document.body.textContent ?? "";

/** The question that is open, and what names it to a screen reader. */
export const question = () => {
  const found = document.querySelector<HTMLElement>('[role="dialog"]');

  if (found === null) {
    return null;
  }

  const name = found.getAttribute("aria-labelledby");

  return {
    element: found,
    name:
      name === null
        ? null
        : (document.querySelector(`#${name}`)?.textContent ?? null),
  };
};

export const inQuestion = (name: string) => {
  const found = [
    ...(question()?.element.querySelectorAll("button") ?? []),
  ].find((button) => button.textContent === name);

  if (found === undefined) {
    throw new Error(`no ${name} in the question`);
  }

  return found;
};

/** The buttons called `name` that are not in the question. */
export const outsideQuestion = (name: string) =>
  buttonsNamed(name).filter(
    (button) => !(question()?.element.contains(button) ?? false)
  );

const pointer = (target: EventTarget, type: string) =>
  target.dispatchEvent(
    new window.PointerEvent(type, {
      bubbles: true,
      button: 0,
      cancelable: true,
      composed: true,
      pointerType: "mouse",
    })
  );

const mouse = (target: EventTarget, type: string) =>
  target.dispatchEvent(
    new window.MouseEvent(type, {
      bubbles: true,
      button: 0,
      cancelable: true,
      composed: true,
    })
  );

/** Presses `target` with a mouse, one event after the other, as a browser sends them. */
export const press = async (target: HTMLElement) => {
  await settledStep(() => {
    pointer(target, "pointerdown");
    mouse(target, "mousedown");

    if (target instanceof HTMLButtonElement) {
      target.focus();
    }
  });
  await settledStep(() => {
    pointer(target, "pointerup");
    mouse(target, "mouseup");
    target.click();
  });
  await settle();
};

export const pressEscape = async () => {
  await settledStep(() => {
    (document.activeElement ?? document.body).dispatchEvent(
      new window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Escape",
      })
    );
  });
};
