import { useSyncExternalStore } from "react";
import type { PropsWithChildren } from "react";

import { HubLogo, UnitIcon } from "@/components/icons";
import { drawnMark, hasMark, systemBrand } from "@/lib/brands";
import type { Brand } from "@/lib/brands";
import { iconsNow, subscribeIcons } from "@/lib/icon-store";
import type { Machine } from "@/lib/machines";

const useIcons = () => useSyncExternalStore(subscribeIcons, iconsNow, iconsNow);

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
  const loaded = useIcons();

  if (brand.logo === "devbox") {
    return <HubLogo className={`${className} shadow-none!`} />;
  }

  const mark = drawnMark(brand, loaded);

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

/** A 36-pixel square with the page's icon corner, as ServerOS draws a service, around a mark. */
export const IconTile = ({ children }: PropsWithChildren) => (
  <span
    aria-hidden="true"
    className="edge squircle grid size-9 shrink-0 place-items-center rounded-(--radius-icon) [--fill:var(--surface)]"
  >
    {children}
  </span>
);

/**
 * A service's tile: its mark in an `IconTile`, or a plain cube where the page has no mark for it,
 * so a unit it does not know still reads as a service and not as a broken image.
 */
export const BrandTile = ({ brand }: { brand: Brand }) => (
  <IconTile>
    {!hasMark(brand) && brand.logo === undefined ? (
      <UnitIcon className="text-muted size-4.5" />
    ) : (
      <BrandMark brand={brand} className="size-5" />
    )}
  </IconTile>
);

/**
 * A fact about a machine in its header, such as where it runs or what it runs: a pill with the
 * brand's mark, when the page has one, before its name. `said` goes before the name for a screen
 * reader, such as `Runs on`, since the mark alone does not say what the fact is.
 */
export const Chip = ({ brand, said }: { brand: Brand; said: string }) => (
  <span className="edge text-soft inline-flex h-6.5 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs whitespace-nowrap [--fill:var(--paper)]">
    <BrandMark brand={brand} className="size-3" />
    <span className="sr-only">{`${said} `}</span>
    {brand.name}
  </span>
);

/**
 * The mark of the system a machine runs, in a 16-pixel slot that stays when the page has no mark
 * for it, so names in a list line up. Hidden from screen readers, as the system's name is said
 * elsewhere in the row.
 */
export const SystemMark = ({
  machine,
}: {
  machine: Pick<Machine, "host" | "kind" | "tailscale">;
}) => {
  const system = systemBrand(machine);

  return (
    <span
      aria-hidden="true"
      className="grid size-4 shrink-0 place-items-center"
    >
      {system === null ? null : (
        <BrandMark brand={system} className="size-3.5" />
      )}
    </span>
  );
};
