import { Container, Wordmark } from "@/components/layout";
import { REPO } from "@/lib/content";

const LINKS = [
  { href: REPO, label: "GitHub" },
  { href: `${REPO}#readme`, label: "README" },
  { href: `${REPO}/blob/main/LICENSE`, label: "MIT License" },
] as const;

export const Footer = () => (
  <footer className="mt-24 md:mt-32">
    <Container>
      <div className="border-line flex flex-col gap-6 border-t py-12 md:flex-row md:items-center md:justify-between">
        <Wordmark />
        <ul className="flex flex-wrap gap-x-6">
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
