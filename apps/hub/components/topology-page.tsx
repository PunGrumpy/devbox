import { createElement } from "react";
import type { ComponentProps } from "react";

import { Refresh } from "@/components/pages";
import { TopologySkeleton } from "@/components/skeleton";
import type { Topology } from "@/components/topology";
import { loadTopology, useTopologyPage } from "@/components/use-topology-page";

/** The map, or its shape until the page that draws it has loaded. */
export const TopologyPage = (props: ComponentProps<typeof Topology>) => {
  const page = useTopologyPage();

  if (page === "failed") {
    return (
      <div className="flex flex-col items-start gap-3" role="alert">
        <p className="text-muted text-sm">
          The map did not load. It comes from the hub, so check that you can
          reach it.
        </p>
        <Refresh label="Try again" onRefresh={loadTopology} />
      </div>
    );
  }

  return page === null ? (
    <div aria-busy="true">
      <output className="sr-only">Loading the map.</output>
      <div inert>
        <TopologySkeleton />
      </div>
    </div>
  ) : (
    createElement(page, props)
  );
};
