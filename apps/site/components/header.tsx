import { Pill } from "@/components/button";
import { GitHubIcon } from "@/components/icons";
import { Container, Wordmark } from "@/components/layout";
import { NAV, REPO } from "@/lib/content";

/** The bar along the top. Its hairline shows once the page has scrolled, so the hero starts clean. */
export const Header = () => (
  <header className="bg-page/70 fixed inset-x-0 top-0 z-50 h-14 backdrop-blur-xl backdrop-saturate-150">
    <Container className="flex h-full items-center justify-between gap-6">
      <a
        aria-label="Devbox, back to the top"
        className="rounded-chip flex h-11 items-center"
        href="#top"
      >
        <Wordmark />
      </a>
      <nav
        aria-label="Sections"
        className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 md:flex"
      >
        {NAV.map(({ href, label }) => (
          <a
            className="text-muted hover:text-fg rounded-chip flex h-11 w-20 items-center justify-center text-sm font-medium transition-colors duration-200"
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
          className="text-muted hover:text-fg wide:grid hidden size-11 place-items-center rounded-full transition-colors duration-200"
          href={REPO}
          rel="noreferrer"
          target="_blank"
        >
          <GitHubIcon className="size-[18px]" />
        </a>
        <Pill href="#start">Get started</Pill>
      </div>
    </Container>
    <div className="bg-line line-on-scroll absolute inset-x-0 bottom-0 h-px" />
  </header>
);
