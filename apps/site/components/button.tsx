import type { PropsWithChildren } from "react";

const BASE =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-medium whitespace-nowrap transition-colors duration-200";

const LOOKS = {
  primary: "bg-fg text-page hover:bg-fg/85",
  secondary: "text-fg ring-line ring-1 ring-inset hover:bg-surface",
} as const;

interface PillProps {
  className?: string;
  href: string;
  look?: keyof typeof LOOKS;
}

/** A link drawn as a pill: white and filled for the one thing to do next, outlined for the rest. */
export const Pill = ({
  children,
  className = "",
  href,
  look = "primary",
}: PropsWithChildren<PillProps>) => {
  const external = href.startsWith("http");

  return (
    <a
      className={`${BASE} ${LOOKS[look]} ${className}`}
      href={href}
      rel={external ? "noreferrer" : undefined}
      target={external ? "_blank" : undefined}
    >
      {children}
    </a>
  );
};
