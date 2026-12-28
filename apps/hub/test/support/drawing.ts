import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { settledStep } from "./step";

/** Draws one page in the window, each time in the place of the last, until `leave` clears it. */
export const createDrawing = () => {
  let root: Root | null = null;

  const draw = async (page: ReactNode) => {
    if (root === null) {
      const { createRoot } = await import("react-dom/client");
      const host = document.createElement("div");

      document.body.append(host);
      root = createRoot(host);
    }

    const shown = root;

    await settledStep(() => {
      shown.render(page);
    });
    await settledStep();
  };

  const leave = async () => {
    await settledStep(() => {
      root?.unmount();
    });
    root = null;
    document.body.replaceChildren();
  };

  return { draw, leave };
};
