import type { Talk } from "@/lib/talks";
import { graphOf } from "@/lib/topology";
import type { Fleet } from "@/lib/topology";
import { linksOf } from "@/lib/topology-links";
import { createLight, linesNow, seatingOf } from "@/lib/topology-lit";
import { planOf } from "@/lib/topology-plan";
import type { Plan } from "@/lib/topology-plan";
import { roomFor } from "@/lib/topology-room";
import { allWires, heardIn, sceneOf, wholeOf } from "@/lib/topology-scene";
import type { Heard } from "@/lib/topology-scene";
import { guessed } from "@/lib/topology-text";
import { keptWhole, loudIn, troubledIn } from "@/lib/topology-wanted";
import { wayTo } from "@/lib/topology-way";

import { faultsOf } from "./topology-faults";

const HEIGHT = 772;

interface Told {
  readonly before?: Plan | null;
  /** The machines to draw whole where the fleet is large, or those with trouble when left out. */
  readonly chosen?: readonly string[];
  /** Where each service was heard on the map before. */
  readonly heard?: Heard;
  readonly opened?: ReadonlySet<string>;
  readonly talks?: readonly Talk[];
  /** How wide the stage is, in px. */
  readonly width?: number;
}

/** The map of `fleet` as the page works it out, with all it was worked out from. */
export const mapOf = (
  fleet: Fleet,
  {
    before = null,
    chosen,
    heard: last = new Map(),
    opened = new Set(),
    talks = [],
    width = 1144,
  }: Told = {}
) => {
  const graph = graphOf(fleet);
  const links = linksOf(graph, talks);
  const heard = heardIn(graph, last);
  const whole = wholeOf(graph, chosen ?? keptWhole([], troubledIn(graph)));

  const ask = {
    opened,
    loud: loudIn(graph),
    measure: guessed,
    room: roomFor({ height: HEIGHT, width }),
    scene: sceneOf(graph, links, whole, heard),
  };

  return { ask, graph, heard, links, whole, plan: planOf(ask, before) };
};

/** What `mapOf` gives. */
export type Mapped = ReturnType<typeof mapOf>;

/** The map with `id` picked: what stands out, and everything on it that breaks a rule. */
export const pickedOn = ({ ask, graph, links, plan }: Mapped, id: string) => {
  const way = wayTo(graph, links, { drawn: allWires(ask.scene), id });
  const bright = createLight(plan, guessed)(way, seatingOf(graph, plan));

  const drawn = [
    ...(bright.isAlone ? [] : linesNow(plan, ask.scene.wires)),
    ...bright.lines,
  ];

  const routes = new Map(drawn.map(({ route }) => [route.id, route]));

  return {
    bright,
    way,
    faults: faultsOf(
      { ...plan, dropped: new Map(), lines: new Map(), routes },
      guessed
    ),
  };
};
