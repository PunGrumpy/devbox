"use client";

import { useEffect } from "react";

import { REDUCED_MOTION } from "@/lib/motion";

/**
 * Makes each section below the first screen rise into place once, as it comes into view. A
 * section starts visible in the page's HTML, so it shows without script; this only holds back the
 * ones not on screen yet.
 */
export const Reveal = () => {
  useEffect(() => {
    const still = window.matchMedia(REDUCED_MOTION).matches;

    const below = still
      ? []
      : [...document.querySelectorAll<HTMLElement>("main > section")].filter(
          (section) => section.getBoundingClientRect().top > window.innerHeight
        );

    for (const section of below) {
      section.dataset.reveal = "waiting";
    }

    const watch = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (isIntersecting && target instanceof HTMLElement) {
            target.dataset.reveal = "shown";
            watch.unobserve(target);
          }
        }
      },
      { rootMargin: "0px 0px -10% 0px" }
    );

    for (const section of below) {
      watch.observe(section);
    }

    return () => {
      watch.disconnect();
    };
  }, []);

  return null;
};
