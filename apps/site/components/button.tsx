import type { PropsWithChildren } from "react";

const BASE =
  "inline-flex h-10 items-center justify-center gap-2 rounded-full px-5 text-button font-button whitespace-nowrap transition-colors duration-200";

const LOOKS = {
  primary: "bg-fg text-page hover:bg-[#d9d9d9]",
  secondary:
    "text-fg shadow-[inset_0_0_0_1px_var(--color-ring)] hover:bg-edge-strong",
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
