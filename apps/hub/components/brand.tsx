import { HubLogo, UnitIcon } from "@/components/icons";
import { systemBrand } from "@/lib/brands";
import type { Brand } from "@/lib/brands";
import type { Machine } from "@/lib/machines";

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
 * brand's mark, when the page has one, before its name. `said` goes before the name for a screen
 * reader, such as `Runs on`, since the mark alone does not say what the fact is.
 */
export const Chip = ({ brand, said }: { brand: Brand; said: string }) => (
  <span className="edge text-soft inline-flex h-6.5 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap [--fill:var(--paper)]">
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

/**
 * The mark of the system a machine runs, in a small tile pinned to the corner of the tile that
 * shows what kind of machine it is, as ServerOS badges a server with its OS. Nothing where the
 * page has no mark for it.
 */
export const SystemBadge = ({
  machine,
}: {
  machine: Pick<Machine, "host" | "kind" | "tailscale">;
}) => {
  const system = systemBrand(machine);

  return system === null || system.mark === null ? null : (
    <span
      aria-hidden="true"
      className="edge squircle absolute -right-1.5 -bottom-1.5 grid size-6 place-items-center rounded-(--radius-icon) [--fill:var(--surface)]"
    >
      <BrandMark brand={system} className="size-3.5" />
    </span>
  );
};
