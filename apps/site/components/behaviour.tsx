"use client";

import { useEffect } from "react";

import { behave } from "@/lib/behave";

/** Runs the page's script under `next dev`. A build puts the same script in the HTML and leaves React out. */
export const Behaviour = () => {
  useEffect(behave, []);

  return null;
};
