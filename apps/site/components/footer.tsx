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
      <div className="border-line flex flex-col gap-6 border-t py-10 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-2">
          <Wordmark />
          <p className="text-label text-fg-2">
            An open-source platform for running coding agents on machines you
            own.
          </p>
        </div>
        <ul className="flex gap-6">
          {LINKS.map(({ href, label }) => (
            <li key={label}>
              <a
                className="text-label text-fg-2 hover:text-fg rounded-md font-medium transition-colors duration-200"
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
