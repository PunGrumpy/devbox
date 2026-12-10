import type { ReactNode } from "react";

import { HubLogo, UnitIcon } from "@/components/icons";
import type { Brand } from "@/lib/brands";

interface MarkProps {
  brand: Brand;
  className: string;
}

/**
 * A brand's own mark, in its own colour where that stands out from the surface and in ink where it
 * would not, or nothing where the page has no mark for it. It is hidden from screen readers: the
 * name beside it says what it is.
 */
export const BrandMark = ({ brand, className }: MarkProps) => {
  if (brand.logo === "devbox") {
    return <HubLogo className={`${className} shadow-none!`} />;
  }

  const { mark } = brand;

  return mark === null ? null : (
    <svg
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      fill="currentColor"
      style={{ color: mark.color }}
      viewBox={mark.viewBox}
    >
      <path d={mark.path} fillRule={mark.fillRule} transform={mark.transform} />
    </svg>
  );
};

/**
 * A service's tile: its mark in a 36-pixel square with the page's icon corner, as ServerOS draws a
 * service, or a plain cube where the page has no mark for it, so a unit it does not know still
 * reads as a service and not as a broken image.
 */
export const BrandTile = ({ brand }: { brand: Brand }) => (
  <span
    aria-hidden="true"
    className="edge squircle grid size-9 shrink-0 place-items-center rounded-(--radius-icon) [--fill:var(--surface)]"
  >
    {brand.mark === null && brand.logo === undefined ? (
      <UnitIcon className="text-muted size-4.5" />
    ) : (
      <BrandMark brand={brand} className="size-5" />
    )}
  </span>
);

/**
 * A fact about a machine in its header, such as where it runs or what it runs: a pill with the
 * mark of whoever makes it, when the page has one, before the words.
 */
export const Chip = ({
  brand,
  children,
}: {
  brand: Brand | null;
  children: ReactNode;
}) => (
  <span className="edge text-soft inline-flex h-6.5 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap [--fill:var(--paper)]">
    {brand === null ? null : <BrandMark brand={brand} className="size-3" />}
    {children}
  </span>
);
