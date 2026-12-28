import { useSyncExternalStore } from "react";
import type { PropsWithChildren } from "react";

import { HubLogo, Solid, UnitIcon } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { drawnMark, serviceBrand, systemBrand } from "@/lib/brands";
import type { Brand } from "@/lib/brands";
import { iconsNow, subscribeIcons } from "@/lib/icon-store";
import { INTEGRATIONS } from "@/lib/integrations";
import type { IntegrationId } from "@/lib/integrations";
import type { Machine } from "@/lib/machines";

const useIcons = () => useSyncExternalStore(subscribeIcons, iconsNow, iconsNow);

interface MarkProps {
  brand: Brand | null;
  className: string;
  fallback: SolidName | undefined;
}

/**
 * Keep the fallback visible while the optional icon chunk loads, or if it never arrives.
 */
export const BrandMark = ({ brand, className, fallback }: MarkProps) => {
  const loaded = useIcons();

  if (brand?.logo === "devbox") {
    return <HubLogo className={`${className} shadow-none!`} />;
  }

  const mark = brand === null ? null : drawnMark(brand, loaded);

  if (mark === null) {
    return fallback === undefined ? (
      <UnitIcon className={className} />
    ) : (
      <Solid className={className} name={fallback} />
    );
  }

  return (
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

/** The mark of something the hub works with, beside its name. */
export const IntegrationMark = ({
  className,
  id,
}: {
  className: string;
  id: IntegrationId;
}) => {
  const { glyph, icon, name } = INTEGRATIONS[id];

  return (
    <BrandMark
      brand={{ icon, name, kind: null, mark: null }}
      className={className}
      fallback={glyph}
    />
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

const SERVICE_GLYPHS = new Map<string, SolidName>([
  ["admin", "settings"],
  ["backup", "disk"],
  ["cache", "storage"],
  ["certificates", "key"],
  ["CI server", "run"],
  ["clock", "clock"],
  ["container runtime", "services"],
  ["firewall", "shield"],
  ["intrusion prevention", "shield"],
  ["login", "terminal"],
  ["logs", "logs"],
  ["mail", "bell"],
  ["man-db", "logs"],
  ["ModemManager", "network"],
  ["multipathd", "storage"],
  ["network", "network"],
  ["NetworkManager", "network"],
  ["printing", "plug"],
  ["process manager", "processes"],
  ["provisioning", "settings"],
  ["scheduler", "calendar"],
  ["security", "shield"],
  ["ssh", "terminal"],
  ["rc-local", "run"],
  ["storage", "storage"],
  ["system", "settings"],
  ["systemd", "machine"],
  ["updates", "updates"],
  ["web server", "network"],
]);

export const BrandTile = ({ brand }: { brand: Brand }) => (
  <IconTile>
    <BrandMark
      brand={brand}
      className="text-muted size-5"
      fallback={SERVICE_GLYPHS.get(brand.kind ?? brand.name)}
    />
  </IconTile>
);

/** What a unit is, by its own mark, beside its name. */
export const ServiceMark = ({ unit }: { unit: string }) => {
  const brand = serviceBrand(unit);

  return (
    <BrandMark
      brand={brand}
      className="size-4 shrink-0"
      fallback={SERVICE_GLYPHS.get(brand.kind ?? brand.name)}
    />
  );
};

export const SystemMark = ({
  className = "size-4",
  machine,
}: {
  className?: string;
  /** Null for one the hub does not list, or has not told of yet. */
  machine: Pick<Machine, "host" | "kind" | "os" | "tailscale"> | null;
}) => (
  <BrandMark
    brand={machine === null ? null : systemBrand(machine)}
    className={`shrink-0 ${className}`}
    fallback={machine?.kind === "vm" ? "machines" : "machine"}
  />
);
