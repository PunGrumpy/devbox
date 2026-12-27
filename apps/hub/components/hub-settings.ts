"use client";

import { useEffect, useState } from "react";

import { requestHubSettings } from "@/lib/hub-settings";
import type { SettingsAnswer } from "@/lib/hub-settings";
import { markSignedOut } from "@/lib/store";

type Said = Awaited<ReturnType<typeof requestHubSettings>>;

const take = (said: Said, onAnswer: (answer: SettingsAnswer) => void) => {
  if (said.kind === "signed-out") {
    markSignedOut();
  } else {
    onAnswer(said);
  }
};

/** How the hub is set up, asked for once by the page that shows it. */
export const useHubSettings = () => {
  const [answer, setAnswer] = useState<SettingsAnswer>({ kind: "asked" });

  useEffect(() => {
    let current = true;

    const ask = async () => {
      const said = await requestHubSettings();

      if (current) {
        take(said, setAnswer);
      }
    };

    void ask();

    return () => {
      current = false;
    };
  }, []);

  return {
    answer,
    askAgain: async () => {
      take(await requestHubSettings(), setAnswer);
    },
  };
};
