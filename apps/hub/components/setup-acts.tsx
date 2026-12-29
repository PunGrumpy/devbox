"use client";

import { createContext, use, useState } from "react";

import { setupsStore } from "@/lib/setups-store";

import type { SetupEdit } from "../../../packages/machine/src/setup";

/** Tells the head of the page what a person's press did, which it says in place of how many share it. */
export const SaidContext = createContext<((words: string) => void) | null>(
  null
);

type Sending =
  | { readonly kind: "idle" | "sending" }
  | { readonly kind: "refused"; readonly why: string };

const IDLE: Sending = { kind: "idle" };

/** Changes the setup `id`, for one place of the page that shows what the hub answers there. */
export const useEdit = (id: string) => {
  const say = use(SaidContext);
  const [state, setState] = useState<Sending>(IDLE);

  return {
    forget: () => {
      setState(IDLE);
    },
    isSending: state.kind === "sending",
    send: async (edit: SetupEdit, said: string) => {
      setState({ kind: "sending" });

      const outcome = await setupsStore.edit(id, edit);

      setState(outcome.ok ? IDLE : { kind: "refused", why: outcome.message });

      if (!outcome.ok) {
        return null;
      }

      say?.(said);

      return outcome.value;
    },
    why: state.kind === "refused" ? state.why : null,
  };
};
