import type { PropsWithChildren, ReactNode } from "react";

export const Container = ({
  children,
  className = "",
}: PropsWithChildren<{ className?: string }>) => (
  <div className={`mx-auto w-full max-w-[1200px] px-6 md:px-8 ${className}`}>
    {children}
  </div>
);

interface SectionProps {
  children: ReactNode;
  id: string;
  label: string;
}

/**
 * A section of the page: a full-width rule with a white tick at its left end, then the small grey
 * label that names it. Its heading comes from the caller, since sections lay theirs out apart.
 */
export const Section = ({ children, id, label }: SectionProps) => (
  <section aria-labelledby={`${id}-title`} className="pt-24 md:pt-32" id={id}>
    <Container>
      <div className="bg-line relative h-px w-full">
        <span className="bg-fg absolute top-0 left-0 h-px w-2" />
      </div>
      <p className="text-label text-fg-2 mt-6 font-medium">{label}</p>
      {children}
    </Container>
  </section>
);

export const Wordmark = () => (
  <span className="text-fg inline-flex items-center gap-2 text-[17px] font-semibold tracking-[-0.02em]">
    <svg
      aria-hidden="true"
      className="size-[18px]"
      fill="none"
      viewBox="0 0 18 18"
    >
      <rect
        height="12"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.75"
        width="15"
        x="1.5"
        y="3"
      />
      <circle cx="6" cy="9" fill="var(--color-accent)" r="1.75" />
    </svg>
    devbox
  </span>
);
