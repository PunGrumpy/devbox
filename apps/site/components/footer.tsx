import { Container, Wordmark } from "@/components/layout";
import { REPO, readme } from "@/lib/content";

const LINKS = [
  { href: REPO, label: "GitHub" },
  { href: readme("readme"), label: "README" },
  { href: `${REPO}/blob/main/LICENSE`, label: "MIT License" },
] as const;

export const Footer = () => (
  <footer className="mt-24 md:mt-32">
    <Container>
      <div className="border-line flex flex-col gap-6 border-t py-12 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-2">
          <Wordmark />
          <p className="text-muted text-sm">
            An open-source platform for running coding agents on machines you
            own.
          </p>
        </div>
        <ul className="flex gap-6">
          {LINKS.map(({ href, label }) => (
            <li key={label}>
              <a
                className="text-muted hover:text-fg rounded-chip inline-flex h-11 items-center text-sm font-medium whitespace-nowrap transition-colors duration-200"
                href={href}
                rel="noreferrer"
                target="_blank"
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </Container>
  </footer>
);
