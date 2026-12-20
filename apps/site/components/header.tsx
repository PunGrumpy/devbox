"use client";

import { useEffect, useRef, useState } from "react";

import { Pill } from "@/components/button";
import { GitHubIcon } from "@/components/icons";
import { Container, Wordmark } from "@/components/layout";
import { NAV, REPO } from "@/lib/content";

/** The bar along the top. Its hairline shows once the page has scrolled, so the hero starts clean. */
export const Header = () => {
  const [scrolled, setScrolled] = useState(false);

  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => {
      setScrolled(entry?.isIntersecting === false);
    });

    if (top.current !== null) {
      watch.observe(top.current);
    }

    return () => {
      watch.disconnect();
    };
  }, []);

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 h-1 w-px"
        ref={top}
      />
      <header className="fixed inset-x-0 top-0 z-50 h-14 bg-[rgb(19_18_17/0.72)] backdrop-blur-xl backdrop-saturate-150">
        <Container className="flex h-full items-center justify-between gap-6">
          <a aria-label="Back to the top" className="rounded-md" href="#top">
            <Wordmark />
          </a>
          <nav
            aria-label="Sections"
            className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-7 md:flex"
          >
            {NAV.map(({ href, label }) => (
              <a
                className="text-label text-fg-2 hover:text-fg rounded-md font-medium transition-colors duration-200"
                href={href}
                key={href}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <a
              aria-label="GitHub"
              className="text-fg-2 hover:text-fg hidden size-9 place-items-center rounded-full transition-colors duration-200 md:grid"
              href={REPO}
              rel="noreferrer"
              target="_blank"
            >
              <GitHubIcon className="size-[18px]" />
            </a>
            <Pill className="h-8 px-4" href="#start">
              Install
            </Pill>
          </div>
        </Container>
        <div
          className={`bg-line absolute inset-x-0 bottom-0 h-px transition-opacity duration-300 ${scrolled ? "opacity-100" : "opacity-0"}`}
        />
      </header>
    </>
  );
};
