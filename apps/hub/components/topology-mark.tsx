import { siGithub } from "simple-icons";

import { BrandMark, ServiceMark, SystemMark } from "@/components/brand";
import { Outline, Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { RunMark, SeverityMark } from "@/components/mark";
import { SubjectMark } from "@/components/subject-mark";
import { colorOf, serviceBrand } from "@/lib/brands";
import type { Reach } from "@/lib/reach";
import type { Outside, Thing, WayIn } from "@/lib/topology";

const SMALL = "size-4";

/** What a thing on the map is, by its own mark, beside its name or in its icon. */
export const ThingMark = ({
  className = SMALL,
  thing,
}: {
  className?: string;
  thing: Thing;
}) => {
  switch (thing.kind) {
    case "machine": {
      return <SystemMark className={className} machine={thing.of} />;
    }

    case "service": {
      return (
        <ServiceMark
          className={className}
          unit={thing.of.unit ?? thing.of.name}
        />
      );
    }

    case "project": {
      return (
        <SubjectMark
          className={className}
          subject={{ kind: "project", project: thing.of }}
        />
      );
    }

    case "database": {
      return (
        <SubjectMark
          className={className}
          subject={{ database: thing.of, kind: "database" }}
        />
      );
    }

    case "domain": {
      return <Outline className={`shrink-0 ${className}`} name="globe" />;
    }

    default: {
      return thing satisfies never;
    }
  }
};

const TAILSCALE = serviceBrand("tailscaled");
const CLOUDFLARE = serviceBrand("cloudflared");

const GITHUB = {
  kind: null,
  mark: {
    color: colorOf(siGithub.hex),
    path: siGithub.path,
    viewBox: "0 0 24 24",
  },
  name: siGithub.title,
};

/** The mark of a way in, or of what else stands outside every machine. */
export const WayMark = ({
  className = SMALL,
  way,
}: {
  className?: string;
  way: Outside | WayIn;
}) => {
  switch (way) {
    case "internet": {
      return <Outline className={`shrink-0 ${className}`} name="globe" />;
    }

    case "tailscale": {
      return (
        <BrandMark
          brand={TAILSCALE}
          className={`shrink-0 ${className}`}
          fallback="network"
        />
      );
    }

    case "github": {
      return (
        <BrandMark brand={GITHUB} className={className} fallback="folder" />
      );
    }

    case "r2": {
      return (
        <BrandMark
          brand={CLOUDFLARE}
          className={`shrink-0 ${className}`}
          fallback="storage"
        />
      );
    }

    case "repository":
    case "s3": {
      return <Outline className={`shrink-0 ${className}`} name="backups" />;
    }

    default: {
      return way satisfies never;
    }
  }
};

const ZONE_GLYPH = {
  machine: "shield",
  some: "network",
} satisfies Partial<Record<Reach, SolidName>>;

/** The mark in the corner of a zone: from where what stands in it can be reached. */
export const ZoneMark = ({ reach }: { reach: Reach }) => {
  switch (reach) {
    case "every": {
      return <WayMark className="size-3.5" way="internet" />;
    }

    case "tailnet": {
      return <WayMark className="size-3.5" way="tailscale" />;
    }

    case "machine":
    case "some": {
      return <Solid className="size-3.5 shrink-0" name={ZONE_GLYPH[reach]} />;
    }

    default: {
      return reach satisfies never;
    }
  }
};

/** How much a thing wants the person, by its look alone. Say it in words beside it. */
export const TroubleMark = ({ trouble }: Pick<Thing, "trouble">) => {
  if (trouble === null) {
    return null;
  }

  return trouble === "failed" ? (
    <RunMark status="failed" />
  ) : (
    <SeverityMark severity="warning" />
  );
};
