import { useSyncExternalStore } from "react";
import type { PropsWithChildren } from "react";

import { HubLogo, Solid, UnitIcon } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import type { IconName } from "@/lib/brand-icons";
import { drawnMark, serviceBrand, systemBrand } from "@/lib/brands";
import type { Brand } from "@/lib/brands";
import { iconsNow, subscribeIcons } from "@/lib/icon-store";
import type { Machine } from "@/lib/machines";
import { entryName, hasForm } from "@/lib/market-ids";
import type { EntryId, FormEntryId } from "@/lib/market-ids";
import { boxOf, markOf } from "@/lib/marks";

const useIcons = () => useSyncExternalStore(subscribeIcons, iconsNow, iconsNow);

interface MarkProps {
  brand: Brand | null;
  className: string;
  fallback: SolidName | undefined;
  /** Set where what is around the mark gives it its colour, and its brand's own does not. */
  plain?: boolean;
}

/**
 * Keep the fallback visible while the optional icon chunk loads, or if it never arrives.
 */
export const BrandMark = ({
  brand,
  className,
  fallback,
  plain = false,
}: MarkProps) => {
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
      style={plain ? undefined : { color: mark.color }}
      viewBox={mark.viewBox}
    >
      <path d={mark.path} fillRule={mark.fillRule} transform={mark.transform} />
    </svg>
  );
};

const FORM_MARKS: Readonly<
  Record<
    FormEntryId,
    { readonly glyph: SolidName; readonly icon?: IconName | undefined }
  >
> = {
  b2: { glyph: "disk", icon: "backblaze" },
  cloudflare: { glyph: "network", icon: "cloudflare" },
  discord: { glyph: "bell", icon: "discord" },
  mcp: { glyph: "agents", icon: "modelcontextprotocol" },
  ntfy: { glyph: "bell", icon: "ntfy" },
  postgres: { glyph: "storage", icon: "postgresql" },
  r2: { glyph: "disk", icon: "cloudflare" },
  s3: { glyph: "disk", icon: "minio" },
  slack: { glyph: "chat" },
  webhook: { glyph: "webhook" },
};

interface EntryMarkProps {
  className?: string;
  id: EntryId;
  /** Set on a tile of the brand's own colour, which gives the mark the one that reads there. */
  plain?: boolean;
  /** How many pixels square the box is that the mark is drawn in. */
  size: number;
}

/** The mark of something the Marketplace has, beside its name. */
export const EntryMark = ({
  className = "",
  id,
  plain = false,
  size,
}: EntryMarkProps) => {
  if (hasForm(id)) {
    const { glyph, icon } = FORM_MARKS[id];

    return (
      <span
        className={`grid shrink-0 *:size-full ${className}`}
        style={{ height: size, width: size }}
      >
        <BrandMark
          brand={{ icon, kind: null, mark: null, name: entryName(id) }}
          className=""
          fallback={glyph}
          plain={plain}
        />
      </span>
    );
  }

  const mark = markOf(id);

  return mark === null ? null : (
    <svg
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      fill="currentColor"
      style={boxOf(mark.viewBox, size)}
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
export const ServiceMark = ({
  className = "size-4",
  unit,
}: {
  className?: string;
  unit: string;
}) => {
  const brand = serviceBrand(unit);

  return (
    <BrandMark
      brand={brand}
      className={`shrink-0 ${className}`}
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
