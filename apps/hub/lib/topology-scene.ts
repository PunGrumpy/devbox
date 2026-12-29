import { hasMark, serviceBrand } from "@/lib/brands";
import { listed } from "@/lib/count";
import { engineText } from "@/lib/databases";
import { countWords } from "@/lib/host";
import { lastSeen, osLabel, osOf } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import { REACHES } from "@/lib/reach";
import type { Listener, Reach } from "@/lib/reach";
import { hostAndPath } from "@/lib/repo";
import { OUTSIDES } from "@/lib/topology";
import type {
  Graph,
  MachineThing,
  Outside,
  ServiceThing,
  Site,
  Thing,
} from "@/lib/topology";
import { frontOn, isTailscale, mayBeOpen, partsOf } from "@/lib/topology-links";
import type { Link, Look } from "@/lib/topology-links";
import type { Face } from "@/lib/topology-text";
import { notesOn } from "@/lib/topology-words";

/** A line of words beneath an icon that does not change with how the thing stands. */
export interface Cap {
  readonly face: Extract<Face, "cap" | "mono">;
  readonly isDomain: boolean;
  readonly text: string;
}

/** What stands on the map as one icon. */
export interface Piece {
  readonly caps: readonly Cap[];
  readonly id: string;
  /** The longest that a line may be of those it keeps room for. One more is kept where it wraps. */
  readonly longest?: string;
  readonly name: string;
  /** How many lines it keeps under its name, so that a state that changes moves nothing. */
  readonly room: number;
}

type PartKind = "base" | "front" | "project" | "service";

/** An icon in a zone of a machine. */
export interface Part extends Piece {
  readonly kind: PartKind;
  /** The databases it is connected to. */
  readonly uses: readonly string[];
}

/** The things of one machine that the same people can reach. */
export interface Zone {
  readonly parts: readonly Part[];
  readonly reach: Reach;
}

/** A machine drawn whole. */
export interface Block {
  readonly about: string | null;
  readonly id: string;
  readonly isOnTailnet: boolean;
  readonly name: string;
  /** What the hub cannot say of it, or null. */
  readonly note: string | null;
  readonly zones: readonly Zone[];
}

/** The machines of a large fleet that are drawn as one icon each. */
export interface Yard {
  readonly id: string;
  readonly isOnTailnet: boolean;
  readonly name: string;
  readonly pieces: readonly Piece[];
}

/** One line that the map draws when nothing is picked. */
export interface Wire {
  readonly from: string;
  readonly id: string;
  /** Whether it is dashed: it may be so, and the hub does not know. */
  readonly isMay: boolean;
  /** How it stands now, or null where one of its ends is offline and it is not drawn. */
  readonly look: Look | null;
  readonly to: string;
}

/** What stands on the map and in which box, and the lines between. It says no size and no place. */
export interface Scene {
  readonly blocks: readonly Block[];
  readonly devices: readonly Piece[];
  /** The talks past those that the map draws while nothing is picked. */
  readonly more: readonly Wire[];
  /** What stands above the boxes: the internet, GitHub, and where the backups go. */
  readonly tops: readonly Piece[];
  /** The lines, the ones that matter most first. */
  readonly wires: readonly Wire[];
  readonly yards: readonly Yard[];
}

/** Every line of a scene, those that are only drawn for a pick too. */
export const allWires = ({ more, wires }: Pick<Scene, "more" | "wires">) => [
  ...wires,
  ...more,
];

/** What the map calls each zone. */
export const ZONE_LABEL = {
  every: "Internet may reach",
  machine: "This machine only",
  some: "Some addresses only",
  tailnet: "Tailscale only",
} satisfies Record<Reach, string>;

const OUTSIDE_LABEL = {
  github: "GitHub",
  r2: "Cloudflare R2",
  repository: "Repository",
  s3: "S3 storage",
} satisfies Record<Outside, string>;

/** What the map calls something that stands outside every machine. */
export const outsideLabel = (outside: Outside) => OUTSIDE_LABEL[outside];

/** What something outside is there for, in a few words. */
export const outsideText = (outside: Outside) =>
  outside === "github" ? "code" : "agent memory";

/** The most machines the map draws whole whatever they hold. */
export const FEW_WHOLE = 4;

/** The most that a larger fleet has whole for the trouble on them. The others say it by their icon. */
export const MOST_WHOLE = 6;

const MOST_TALKS = 24;

/** The box of a zone on the map. */
export const zoneIdOf = (machine: string, reach: Reach) =>
  `${machine}#${reach}`;

/** The box of the machines that are one icon each. */
export const yardIdOf = (isOnTailnet: boolean) =>
  isOnTailnet ? "more" : "more-apart";

const capOf = (
  text: string,
  { face = "cap", isDomain = false }: Partial<Omit<Cap, "text">> = {}
) => ({ face, isDomain, text }) satisfies Cap;

const PORTS_SHOWN = 2;

/** The first ports of `listener` from where it can be reached the widest, each number once. */
export const portsShort = ({ reach, sockets }: Listener) => {
  const all = new Set(sockets.map(({ port }) => port));

  const widest = new Set(
    sockets.flatMap((each) => (each.reach === reach ? [each.port] : []))
  );

  const shown = [...widest].slice(0, PORTS_SHOWN);
  const more = all.size - shown.length;

  return [
    ...shown.map((port) => `:${port}`),
    ...(more === 0 ? [] : [`+${more}`]),
  ].join(" ");
};

const domainsText = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? "No domain")
    : `${names[0]} +${names.length - 1}`;

/** The box a thing of a machine stands in, by who can reach it. */
export const reachOfThing = (thing: Exclude<Thing, MachineThing>) => {
  switch (thing.kind) {
    case "service": {
      return thing.of.reach;
    }

    case "project": {
      return thing.of.domains.length === 0 ? "machine" : "every";
    }

    case "domain": {
      return "every";
    }

    case "database": {
      return "machine";
    }

    default: {
      return thing satisfies never;
    }
  }
};

const usesBy = ({ lines }: Site) =>
  Map.groupBy(
    lines.filter(({ holds, kind }) => holds && kind === "uses"),
    ({ from }) => from
  );

const partOf = (
  thing: Exclude<Thing, MachineThing>,
  { front, uses }: { front: string | null; uses: ReturnType<typeof usesBy> }
) => {
  const { id, name } = thing;
  const plain = { id, name, uses: [] };

  switch (thing.kind) {
    case "service": {
      const ports = portsShort(thing.of);

      return {
        ...plain,
        caps: ports === "" ? [] : [capOf(ports, { face: "mono" })],
        kind: id === front ? "front" : "service",
        room: 1,
      } satisfies Part;
    }

    case "project": {
      return {
        ...plain,
        caps: [
          capOf(domainsText(thing.of.domains.map((domain) => domain.name)), {
            isDomain: thing.of.domains.length > 0,
          }),
        ],
        kind: "project",
        room: 2,
        uses: (uses.get(id) ?? []).map(({ to }) => to),
      } satisfies Part;
    }

    case "database": {
      return {
        ...plain,
        caps: [capOf(engineText(thing.of))],
        kind: "base",
        room: 1,
      } satisfies Part;
    }

    case "domain": {
      return {
        ...plain,
        caps: [capOf("Cloudflare Tunnel")],
        kind: "service",
        room: 1,
      } satisfies Part;
    }

    default: {
      return thing satisfies never;
    }
  }
};

const isTunnel = ({ lines }: Site, { id }: Thing) =>
  lines.some(({ from, kind }) => kind === "serves" && from === id) &&
  !lines.some(({ from, kind, to }) => {
    const [first] = to.split("/");

    return kind === "serves" && from === id && first === "project";
  });

const aboutOf = (machine: Machine) => {
  const os = osOf(machine);

  if (os !== undefined) {
    const system = [os.name, os.version].filter(Boolean).join(" ");

    return os.t3os === undefined || os.t3os === null
      ? system
      : `t3os on ${system}`;
  }

  return machine.tailscale === null ? null : osLabel(machine);
};

const standingOn = (site: Site) =>
  site.things.filter(
    (thing) =>
      !isTailscale(thing) && (thing.kind !== "domain" || isTunnel(site, thing))
  );

const rankOf = (thing: Thing) => {
  if (thing.kind !== "service") {
    return 0;
  }

  const brand = serviceBrand(thing.of.unit ?? thing.of.name);

  if (brand.kind === "ssh") {
    return 1;
  }

  if (brand.name === "T3 Code") {
    return 2;
  }

  return hasMark(brand) ? 3 : 4;
};

const isOnIt = ({ of }: MachineThing) => of.tailscale !== null;

/** Where each service listens, by id. */
export type Heard = ReadonlyMap<string, Listener>;

/**
 * Where each service of `graph` listens. One that failed listens on nothing, so it has what it had
 * in `before`: its icon then stays where a person saw it.
 */
export const heardIn = ({ things }: Pick<Graph, "things">, before: Heard) =>
  new Map(
    [...things].flatMap(([id, thing]) => {
      if (thing.kind !== "service") {
        return [];
      }

      const last = thing.of.sockets.length > 0 ? thing.of : before.get(id);

      return last === undefined ? [] : [[id, last] as const];
    })
  ) satisfies Heard;

const asHeard = (thing: Exclude<Thing, MachineThing>, heard: Heard) =>
  thing.kind === "service"
    ? { ...thing, of: heard.get(thing.id) ?? thing.of }
    : thing;

const blockOf = (site: Site, heard: Heard) => {
  const { machine } = site;
  const by = { front: frontOn(site), uses: usesBy(site) };
  const standing = standingOn(site).toSorted((a, b) => rankOf(a) - rankOf(b));

  const zoned = Map.groupBy(
    standing.map((thing) => asHeard(thing, heard)),
    reachOfThing
  );

  const [note = null] = notesOn(site);

  return {
    about: aboutOf(machine.of),
    id: machine.id,
    isOnTailnet: isOnIt(machine),
    name: machine.name,
    note:
      note !== null && zoned.size > 0
        ? note.replace("What runs", "What else runs")
        : note,
    zones: REACHES.flatMap((reach) => {
      const things = zoned.get(reach);

      return things === undefined
        ? []
        : [{ parts: things.map((thing) => partOf(thing, by)), reach }];
    }),
  } satisfies Block;
};

const pieceOf = ({ id, name }: MachineThing) =>
  ({ id, name, caps: [], room: 1 }) satisfies Piece;

const yardsOf = (sites: readonly Site[], hasWhole: boolean) =>
  [true, false].flatMap((isOnTailnet) => {
    const pieces = sites.flatMap(({ machine }) =>
      isOnIt(machine) === isOnTailnet ? [pieceOf(machine)] : []
    );

    return pieces.length === 0
      ? []
      : [
          {
            id: yardIdOf(isOnTailnet),
            name: countWords(
              pieces.length,
              hasWhole ? "more machine" : "machine"
            ),
            isOnTailnet,
            pieces,
          } satisfies Yard,
        ];
  });

const STORES = new Map<string, Outside>([
  ["r2", "r2"],
  ["s3", "s3"],
]);

/** Where the backups of the agents' memory on `machine` go, or null where it makes none. */
export const storeOf = ({ backupSetup }: Machine) => {
  if (backupSetup === undefined || backupSetup.off) {
    return null;
  }

  const { place } = backupSetup;

  return place === null ? null : (STORES.get(place) ?? "repository");
};

/** Whether the code of `project` comes from GitHub. */
export const isFromGithub = ({ source, spec }: Project) => {
  const url = source.url ?? spec.source.url;

  return url !== undefined && hostAndPath(url).startsWith("github.com/");
};

const hasCode = ({ things }: Site) =>
  things.some((thing) => thing.kind === "project" && isFromGithub(thing.of));

/** A line from one thing to another. */
export const wireOf = (
  from: string,
  to: string,
  look: Look | null,
  isMay = look === "may"
) => ({ from, isMay, look, to, id: `${from}>${to}` }) satisfies Wire;

/** Whether a line that leads to `thing` leads to nothing that answers. */
export const isBroken = ({ isUp, trouble }: Thing) =>
  !isUp && trouble === "failed";

const isListening = (thing: Thing): thing is ServiceThing =>
  thing.kind === "service" && thing.of.reach === "every" && !isTailscale(thing);

const leadsTo = (site: Site, heard: Heard) => {
  const { lines, machine, things } = site;
  const front = frontOn(site);
  const known = machine.isUp ? "known" : null;
  const zone = zoneIdOf(machine.id, "every");

  const tunnels = things.flatMap((thing) =>
    thing.kind === "domain" && isTunnel(site, thing)
      ? [wireOf("internet", thing.id, known, false)]
      : []
  );

  if (front !== null) {
    return [wireOf("internet", front, known, false), ...tunnels];
  }

  const isServed = lines.some(
    ({ kind, to }) => kind === "serves" && to !== machine.id
  );

  if (isServed) {
    return [wireOf("internet", zone, known, false), ...tunnels];
  }

  if (
    tunnels.length > 0 ||
    !things.some((thing) => isListening(asHeard(thing, heard)))
  ) {
    return tunnels;
  }

  return [
    wireOf("internet", zone, things.some(mayBeOpen) ? "may" : null, true),
  ];
};

const lookOn = ({ isUp }: MachineThing, isBad: boolean) => {
  if (!isUp) {
    return null;
  }

  return isBad ? ("broken" as const) : ("known" as const);
};

const servedOn = (site: Site) => {
  const front = frontOn(site);

  return front === null
    ? []
    : site.things.flatMap((thing) =>
        thing.kind === "project" && thing.of.domains.length > 0
          ? [
              wireOf(
                front,
                thing.id,
                lookOn(site.machine, isBroken(thing)),
                false
              ),
            ]
          : []
      );
};

const usedOn = ({ lines, machine, things }: Site) => {
  const byId = new Map<string, Thing>(things.map((each) => [each.id, each]));

  return lines.flatMap(({ from, holds, kind, to }) => {
    if (kind !== "uses" || !holds) {
      return [];
    }

    const isBad = [from, to].some((id) => {
      const thing = byId.get(id);

      return thing !== undefined && isBroken(thing);
    });

    return [wireOf(from, to, lookOn(machine, isBad), false)];
  });
};

const memoryWire = ({ of }: MachineThing, from: string) => {
  const store = storeOf(of);

  return store === null
    ? []
    : [
        wireOf(
          from,
          store,
          of.backup?.last === "failed" ? "broken" : "known",
          false
        ),
      ];
};

const byLook = { broken: 0, known: 1, may: 2 } satisfies Record<Look, number>;

const together = (wires: readonly Wire[]) =>
  [...Map.groupBy(wires, ({ id }) => id).values()].flatMap((same) => {
    const [first] = same.toSorted(
      (a, b) =>
        (a.look === null ? 3 : byLook[a.look]) -
        (b.look === null ? 3 : byLook[b.look])
    );

    return first === undefined ? [] : [first];
  });

const yardWires = (sites: readonly Site[], heard: Heard) =>
  together(
    sites.flatMap((site) => {
      const { machine } = site;
      const yard = yardIdOf(isOnIt(machine));
      const leads = leadsTo(site, heard);

      return [
        ...leads.map(({ isMay, look }) => ({
          ...wireOf("internet", yard, look, isMay),
          id: `internet>${yard}${isMay ? "?" : ""}`,
        })),
        ...(hasCode(site) ? [wireOf("github", yard, "known", false)] : []),
        ...memoryWire(machine, yard),
      ];
    })
  );

const knownFirst = (wires: readonly Wire[]) =>
  wires.filter(
    ({ id }) => !id.endsWith("?") || !wires.some((each) => `${each.id}?` === id)
  );

const talkWires = (
  { things }: Graph,
  links: readonly Link[],
  seatOf: (id: string) => string
) =>
  together(
    links.flatMap(({ from, kind, look, to }) => {
      const [one, other] = [things.get(from), things.get(to)];

      return kind === "talks" && one?.machine !== other?.machine
        ? [wireOf(seatOf(from), seatOf(to), look, false)]
        : [];
    })
  );

const topsOf = (servers: readonly Site[]) => {
  const stores = new Set(servers.map(({ machine }) => storeOf(machine.of)));

  const isThere = (outside: Outside) =>
    outside === "github" ? servers.some(hasCode) : stores.has(outside);

  return [
    {
      caps: [],
      id: "internet",
      longest: "9,999 ports may be open",
      name: "Internet",
      room: 2,
    },
    ...OUTSIDES.flatMap((outside) =>
      isThere(outside)
        ? [
            {
              caps: [capOf(outsideText(outside))],
              id: outside,
              name: outsideLabel(outside),
              room: 1,
            },
          ]
        : []
    ),
  ] satisfies Piece[];
};

/** Where each thing with no icon of its own stands: a domain at its project, and a thing at its machine. */
export const seatsOf = ({ sites }: Graph, whole: ReadonlySet<string>) => {
  const seats = new Map<string, string>();

  for (const site of sites) {
    const { lines, machine, things } = site;
    const own = new Set(standingOn(site).map(({ id }) => id));

    for (const { id } of things) {
      const served = lines.find(
        ({ from, kind }) => kind === "serves" && from === id
      );

      const at = own.has(id) ? id : (served?.to ?? machine.id);

      if (!whole.has(machine.id)) {
        seats.set(id, machine.id);
      } else if (at !== id) {
        seats.set(id, at);
      }
    }
  }

  return seats;
};

/** The machines of `graph` to draw whole: all of a few, and of many those in `chosen`, in that order. */
export const wholeOf = (graph: Graph, chosen: Iterable<string>) => {
  const servers = partsOf(graph).servers.map(({ machine }) => machine.id);
  const there = new Set(servers);

  return servers.length <= FEW_WHOLE
    ? servers
    : [...new Set(chosen)].filter((id) => there.has(id));
};

/**
 * Everything that stands on the map and the lines between, with the machines of `whole` drawn whole
 * and each service where it was `heard`.
 */
export const sceneOf = (
  graph: Graph,
  links: readonly Link[],
  whole: readonly string[],
  heard: Heard = heardIn(graph, new Map())
) => {
  const { devices, servers } = partsOf(graph);
  const byId = new Map(servers.map((site) => [site.machine.id, site]));
  const drawn = whole.flatMap((id) => byId.get(id) ?? []);
  const isWhole = new Set(whole);
  const small = servers.filter(({ machine }) => !isWhole.has(machine.id));
  const seats = seatsOf(graph, isWhole);
  const talks = talkWires(graph, links, (id) => seats.get(id) ?? id);

  return {
    blocks: drawn.map((site) => blockOf(site, heard)),
    devices: devices.map(pieceOf),
    tops: topsOf(servers),
    wires: [
      ...drawn.flatMap((site) => leadsTo(site, heard)),
      ...drawn.flatMap(servedOn),
      ...knownFirst(yardWires(small, heard)),
      ...drawn.flatMap(usedOn),
      ...drawn.flatMap((site) => [
        ...(hasCode(site)
          ? [wireOf("github", site.machine.id, "known", false)]
          : []),
        ...memoryWire(site.machine, site.machine.id),
      ]),
      ...talks.slice(0, MOST_TALKS),
    ],
    more: talks.slice(MOST_TALKS),
    yards: yardsOf(small, drawn.length > 0),
  } satisfies Scene;
};

const seenText = (machine: Machine, now: number) =>
  lastSeen(machine, now) ?? "Offline";

/** What a machine drawn as one icon says beneath its name, without what is wrong with it. */
export const summaryOf = (site: Site, now: number) => {
  const { machine, things } = site;

  if (!machine.isUp) {
    return seenText(machine.of, now);
  }

  const domains = things.filter(({ kind }) => kind === "domain").length;

  if (domains > 0) {
    return countWords(domains, "domain");
  }

  if (machine.of.host === undefined) {
    return "Not known";
  }

  const open = things.flatMap((thing) =>
    mayBeOpen(thing)
      ? thing.of.sockets.filter(({ reach }) => reach === "every")
      : []
  );

  if (open.length > 0) {
    return `${countWords(open.length, "port")} may be open`;
  }

  const reaches = new Set(
    things.flatMap((thing) =>
      thing.kind === "service" && !isTailscale(thing) ? [thing.of.reach] : []
    )
  );

  const widest = REACHES.find((reach) => reaches.has(reach));

  return widest === undefined ? "Nothing listens" : ZONE_LABEL[widest];
};

/** What the person's own device says beneath its name. */
export const deviceText = ({ isUp, of }: MachineThing, now: number) =>
  isUp ? osLabel(of) : seenText(of, now);

/** `names` with no more than two of them, and how many more there are. */
export const someOf = (names: readonly string[], most = 2) =>
  names.length <= most + 1
    ? listed(names)
    : listed([...names.slice(0, most), `${names.length - most} more`]);
