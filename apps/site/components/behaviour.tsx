"use client";

import { useEffect } from "react";

import { behave } from "@/lib/behave";

/** Runs the page's script. */
export const Behaviour = () => {
  useEffect(behave, []);

  return null;
};
