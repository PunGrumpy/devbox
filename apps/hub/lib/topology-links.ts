import { baseOf } from "@/lib/brands";
import { isTailscaleOnly } from "@/lib/machines";
import { thingsAt } from "@/lib/talks";
import type { End, Talk } from "@/lib/talks";
import { idOf, walk, WAYS_IN } from "@/lib/topology";
import type {
  Graph,
  MachineThing,
  ServiceThing,
  Site,
  Thing,
} from "@/lib/topology";

/** How sure a line is: the hub knows of it, it may be so, or it leads to what does not answer. */
export type Look = "broken" | "known" | "may";

/** One line of the map, between a way in and what it leads to, or between two that talked. */
export interface Link {
  readonly from: string;
  readonly key: string;
  readonly kind: "leads" | "talks";
  readonly look: Look;
  readonly to: string;
}

const isDevice = ({ machine: { of }, things }: Site) =>
  isTailscaleOnly(of) && things.length === 0;

/**
 * The machines of the map apart from the devices. A device is known from Tailscale alone, so all the
 * hub can say of it is that it is a way in to the others.
 */
export const partsOf = ({ sites }: Pick<Graph, "sites">) => ({
  devices: sites.flatMap((site) => (isDevice(site) ? [site.machine] : [])),
  servers: sites.filter((site) => !isDevice(site)),
});

/** Whether `machine` can be reached over Tailscale now. */
export const isOnTailnet = ({ of: { tailscale }, isUp }: MachineThing) =>
  isUp && tailscale?.online === true;

/** Whether `thing` is Tailscale itself, which the map draws as a way in and not as what it leads to. */
export const isTailscale = (thing: Thing) =>
  thing.kind === "service" &&
  baseOf(thing.of.unit ?? thing.of.name) === "tailscaled";

/** Whether `thing` listens on every address, so that the internet may reach it. */
export const mayBeOpen = (thing: Thing): thing is ServiceThing =>
  thing.kind === "service" &&
  thing.of.reach === "every" &&
  thing.isUp &&
  !isTailscale(thing);

/** What takes the visitors of the projects on a machine, by id, or null where the hub knows of none. */
export const frontOn = ({ lines }: Pick<Site, "lines">) =>
  lines.find(({ kind }) => kind === "comes by")?.to ?? null;

const linkOf = (kind: Link["kind"], look: Look, from: string, to: string) =>
  ({
    key: `${kind} ${from} ${to}`,
    from,
    kind,
    look,
    to,
  }) satisfies Link;

const lookOf = ({ isUp, trouble }: Thing) =>
  !isUp && trouble === "failed"
    ? ("broken" satisfies Look)
    : ("known" satisfies Look);

const leadsTo = (site: Site) => {
  const { lines, machine, things } = site;

  if (!machine.isUp) {
    return [];
  }

  const front = frontOn(site);

  const byId = new Map<string, Thing>(things.map((thing) => [thing.id, thing]));

  const served = lines.flatMap(({ from, kind, to }) =>
    kind === "serves"
      ? [linkOf("leads", lookOf(byId.get(to) ?? machine), "internet", from)]
      : []
  );

  const open = things.flatMap((thing) =>
    mayBeOpen(thing) && thing.id !== front
      ? [linkOf("leads", "may", "internet", thing.id)]
      : []
  );

  return isOnTailnet(machine)
    ? [linkOf("leads", "known", "tailscale", machine.id), ...served, ...open]
    : [...served, ...open];
};

/** What the map knows the machine `name` by. */
export const machineIdOf = (name: string) =>
  idOf({ kind: "machine", machine: name, name });

const idsAt = (end: End, { things }: Graph) => {
  if (end.kind !== "machine") {
    return [];
  }

  const held = thingsAt(end).filter((id) => things.has(id));
  const self = machineIdOf(end.machine);

  return held.length > 0 || !things.has(self) ? held : [self];
};

const isWithin = ({ things }: Graph, one: string, other: string) => {
  const [a, b] = [things.get(one), things.get(other)];

  return (
    a?.machine === b?.machine &&
    (a?.kind === "machine" || b?.kind === "machine")
  );
};

const talked = (graph: Graph, talks: readonly Talk[]) =>
  talks.flatMap(({ from, to }) =>
    idsAt(from, graph).flatMap((one) =>
      idsAt(to, graph).flatMap((other) =>
        one === other || isWithin(graph, one, other)
          ? []
          : [linkOf("talks", "known", one, other)]
      )
    )
  );

/**
 * Every line of the map, each once: from a way in to what it leads to, and between two things that
 * talked. A machine that is offline is reached by nothing.
 */
export const linksOf = (graph: Graph, talks: readonly Talk[]) => {
  const { servers } = partsOf(graph);
  const links = [...servers.flatMap(leadsTo), ...talked(graph, talks)];

  return [...new Map(links.map((link) => [link.key, link])).values()];
};

/** What stays bright once a person picks something: the things and the lines, by id and by key. */
export interface Lit {
  readonly ids: ReadonlySet<string>;
  readonly links: ReadonlySet<string>;
}

const wayOf = ({ things }: Graph, id: string) => {
  const thing = things.get(id);

  if (thing === undefined) {
    return id;
  }

  return thing.kind === "machine" && isTailscaleOnly(thing.of)
    ? "tailscale"
    : null;
};

const ownOf = (graph: Graph, id: string) =>
  new Set([
    id,
    ...(["neededBy", "needs"] as const).flatMap((way) =>
      walk(graph, id, way).map((each) => each.id)
    ),
  ]);

/**
 * What `id` needs and what needs it, with each line that leads there or that it talked over. A
 * machine stands for all that is on it, and a device for Tailscale, which it comes in by. Null for
 * what is not on the map.
 */
export const litOf = (graph: Graph, links: readonly Link[], id: string) => {
  const thing = graph.things.get(id);

  if (thing === undefined && !WAYS_IN.some((way) => way === id)) {
    return null;
  }

  const way = wayOf(graph, id);
  const own = ownOf(graph, id);
  const speaks = thing?.kind === "machine" ? own : new Set([id]);

  const hit = links.filter(({ from, kind, to }) => {
    if (kind === "talks") {
      return speaks.has(from) || speaks.has(to);
    }

    return way === null ? own.has(to) : from === way;
  });

  const ids = [
    ...own,
    ...hit.flatMap(({ from, to }) => [from, to]),
    ...(id === "tailscale"
      ? partsOf(graph).devices.map((each) => each.id)
      : []),
  ];

  return {
    ids: new Set(
      ids.flatMap((each) => {
        const on = graph.things.get(each)?.machine;

        return on === undefined ? [each] : [each, machineIdOf(on)];
      })
    ),
    links: new Set(hit.map(({ key }) => key)),
  } satisfies Lit;
};
