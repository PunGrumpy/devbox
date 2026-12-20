import type { PropsWithChildren, ReactNode } from "react";

export const Container = ({
  children,
  className = "",
}: PropsWithChildren<{ className?: string }>) => (
  <div className={`max-w-page mx-auto w-full px-6 md:px-8 ${className}`}>
    {children}
  </div>
);

interface SectionProps {
  children: ReactNode;
  id: string;
  intro?: ReactNode;
  title: ReactNode;
}

/**
 * A section of the page: a full-width rule with a white tick at its left end, the heading, and
 * beside it on a wide page the one paragraph that introduces it, if it has one.
 */
export const Section = ({ children, id, intro, title }: SectionProps) => (
  <section aria-labelledby={`${id}-title`} className="pt-24 md:pt-32" id={id}>
    <Container>
      <div className="bg-line relative h-px w-full">
        <span className="bg-fg absolute top-0 left-0 h-px w-2" />
      </div>
      <div
        className={`mt-6 grid gap-4 ${intro === undefined ? "" : "wide:grid-cols-2 wide:gap-16"}`}
      >
        <h2
          className="font-heading text-2xl text-balance md:text-3xl"
          id={`${id}-title`}
        >
          {title}
        </h2>
        {intro === undefined ? null : (
          <p className="text-muted wide:pt-1 max-w-2xl text-base">{intro}</p>
        )}
      </div>
      <div className="mt-8 md:mt-12">{children}</div>
    </Container>
  </section>
);

/** A large rounded card on the page's surface colour. */
export const Card = ({
  children,
  className = "",
}: PropsWithChildren<{ className?: string }>) => (
  <li className={`bg-surface rounded-card ${className}`}>{children}</li>
);

export const Wordmark = () => (
  <span className="text-fg inline-flex items-center gap-2 text-lg font-semibold">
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
      <circle cx="6" cy="9" fill="currentColor" r="1.75" />
    </svg>
    devbox
  </span>
);
