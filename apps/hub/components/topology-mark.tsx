import { BrandMark, ServiceMark, SystemMark } from "@/components/brand";
import { Outline } from "@/components/icons";
import { RunMark, SeverityMark } from "@/components/mark";
import { SubjectMark } from "@/components/subject-mark";
import { serviceBrand } from "@/lib/brands";
import type { Thing, WayIn } from "@/lib/topology";

/** What a thing on the map is, by its own mark, beside its name. */
export const ThingMark = ({ thing }: { thing: Thing }) => {
  switch (thing.kind) {
    case "machine": {
      return <SystemMark machine={thing.of} />;
    }

    case "service": {
      return <ServiceMark unit={thing.of.unit ?? thing.of.name} />;
    }

    case "project": {
      return <SubjectMark subject={{ kind: "project", project: thing.of }} />;
    }

    case "database": {
      return <SubjectMark subject={{ database: thing.of, kind: "database" }} />;
    }

    case "domain": {
      return <Outline className="size-4 shrink-0" name="globe" />;
    }

    default: {
      return thing satisfies never;
    }
  }
};

const TAILSCALE = serviceBrand("tailscaled");

/** The mark of a way in. */
export const WayMark = ({ way }: { way: WayIn }) =>
  way === "internet" ? (
    <Outline className="size-4 shrink-0" name="globe" />
  ) : (
    <BrandMark
      brand={TAILSCALE}
      className="size-4 shrink-0"
      fallback="network"
    />
  );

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
