import type { Folk, Scene } from "@/world/engine/types";
import {
  BACK,
  COUNTER,
  COVER,
  FLANK,
  LENS,
  PAVEMENT,
  STOREYS,
} from "@/world/hq/house";
import { add } from "@/world/town/drafts";
import type { Machine } from "@/world/town/drafts";
import { deepOf, needOf, stallOf } from "@/world/town/lots";
import type { Stall } from "@/world/town/lots";
import { machinesOf } from "@/world/town/plan";

const WIDE = { least: 7, most: 34 };
const DEPTHS = [3.9, 5.7, 7.5];
const MOST_PARTS = 9;
const MOST_ROWS = 6;
const LEAST_WING = 3.1;
const SHUT = 2.6;
const EMPTY = 3.9;
const NARROW = 0.9;
const SIGN = 1.7;
const KEEPS = 1.06;
const OWN = { least: 0.52, most: 5 };
const SPLIT = 0.95;

/** A machine, or a part of one that has too many agents for one floor, before it has a place. */
export interface Tenant {
  readonly machine: Machine;
  readonly part: number;
  readonly share: number;
}

/** A tenant with the room it gets. */
export interface Sized extends Tenant {
  readonly stall: Stall;
  readonly w: number;
}

/** One floor before it has a place: who is on it, and how deep it is. */
export interface Floor {
  readonly d: number;
  readonly rows: number;
  readonly tenants: readonly Sized[];
  readonly zone: number;
}

/** A house, and how large it would be drawn. */
export interface Draft {
  readonly across: number;
  readonly floors: readonly Floor[];
  readonly score: number;
}

const groupOf = ({ status }: Folk) => {
  if (status === "idle") {
    return "rest";
  }

  return status === "blocked" || status === "failed" ? "front" : "bench";
};

const shared = (folks: readonly Folk[], parts: number) => {
  const out: Folk[][] = Array.from({ length: parts }, () => []);

  for (const own of Map.groupBy(folks, groupOf).values()) {
    const each = Math.ceil(own.length / parts);

    for (const [index, folk] of own.entries()) {
      out[Math.floor(index / each)]?.push(folk);
    }
  }

  return out;
};

const shareOf = ({ need: { hosts }, standing }: Machine) => {
  const benches = add(hosts.map(([, count]) => count));

  return standing === "open" ? Math.max(EMPTY, benches + 1.6) : SHUT;
};

const tenantOf = (machine: Machine, part = 0) =>
  ({ machine, part, share: shareOf(machine) }) satisfies Tenant;

const split = (machine: Machine, inner: number, most: number) => {
  for (let parts = 1; parts <= MOST_PARTS; parts += 1) {
    const folks = shared(machine.folks, parts);
    const [first = []] = folks;
    const isLast = parts === MOST_PARTS;

    if (isLast || stallOf(needOf(first), inner, COUNTER).d <= most) {
      return folks.map((own, part) =>
        tenantOf({ ...machine, folks: own, need: needOf(own) }, part)
      );
    }
  }

  return [tenantOf(machine)];
};

const packed = (tenants: readonly Tenant[], count: number) => {
  const rows: { list: Tenant[]; load: number }[] = Array.from(
    { length: count },
    () => ({ list: [], load: 0 })
  );

  for (const tenant of tenants.toSorted(
    (one, other) => other.share - one.share
  )) {
    const [least] = rows.toSorted((one, other) => one.load - other.load);

    least?.list.push(tenant);

    if (least !== undefined) {
      least.load += tenant.share;
    }
  }

  return rows.flatMap(({ list }) =>
    list.length === 0
      ? []
      : [list.toSorted((one, other) => one.machine.at - other.machine.at)]
  );
};

const floorOf = (tenants: readonly Tenant[], inner: number) => {
  const all = add(tenants.map(({ share }) => share));

  const sized = tenants.map((tenant) => {
    const w = (inner * tenant.share) / all;

    return {
      ...tenant,
      w,
      stall: stallOf(tenant.machine.need, w, COUNTER),
    } satisfies Sized;
  });

  const rows = Math.max(...sized.map(({ stall }) => stall.rows));
  const zone = Math.max(...sized.map(({ stall }) => stall.zone));

  return {
    rows,
    zone,
    d: deepOf(rows, zone, COUNTER),
    tenants: sized,
  } satisfies Floor;
};

const scoreOf = (floors: readonly Floor[], across: number, view: number) => {
  const yaw = Math.abs(view < NARROW ? LENS.narrow : LENS.yaw);
  const count = Math.max(1, floors.length);

  const deep =
    BACK +
    COVER +
    PAVEMENT +
    add(floors.map(({ d }) => d - COVER)) +
    (floors.length === 0 ? 2.6 : 0);

  const tall = STOREYS.first + STOREYS.rise * count + SIGN;
  const wide = across * Math.cos(yaw) + deep * Math.sin(yaw);

  const high =
    (across * Math.sin(yaw) + deep * Math.cos(yaw)) * Math.sin(LENS.pitch) +
    tall * Math.cos(LENS.pitch);

  return Math.min(view / wide, 1 / high);
};

const ownStoreys = (machines: readonly Machine[], count: number) => {
  const open = machines.filter(({ standing }) => standing === "open").length;
  const wanted = Math.ceil(open + (machines.length - open) / 3);

  return Math.min(1, count / Math.min(OWN.most, Math.max(1, wanted)));
};

/**
 * The house for `scene` that is drawn the largest in a view of `view`, wide over high, and no narrower
 * than `least`, where a machine with a storey of its own is worth a smaller drawing. One with as many `floors` as before is as good as one a little larger.
 */
export const bestDraft = (
  scene: Scene,
  {
    floors,
    least,
    view,
  }: {
    readonly floors: number | null;
    readonly least: number;
    readonly view: number;
  }
) => {
  const machines = machinesOf(scene);
  const from = Math.ceil(Math.max(WIDE.least, least));
  let best: Draft | null = null;
  let score = 0;

  for (const most of DEPTHS) {
    for (let inner = from; inner <= WIDE.most; inner += 1) {
      const parts = machines.map((machine) => split(machine, inner, most));
      const whole = parts.filter((own) => own.length > 1).flat();
      const small = parts.filter((own) => own.length === 1).flat();
      const rows = Math.min(MOST_ROWS, small.length);

      for (let count = Math.min(1, rows); count <= rows; count += 1) {
        const lists = [
          ...whole.map((tenant) => [tenant]),
          ...packed(small, count),
        ];

        const made = lists.map((tenants) => floorOf(tenants, inner));

        const isRoomy = made.every(({ tenants }) =>
          tenants.every(({ w }) => w >= LEAST_WING)
        );

        const across = FLANK.left + inner + FLANK.right;
        const apart = ownStoreys(machines, made.length);

        const own =
          scoreOf(made, across, view) *
          (OWN.least + (1 - OWN.least) * apart) *
          SPLIT **
            (whole.length - new Set(whole.map(({ machine }) => machine)).size);

        const kept = own * (made.length === floors ? KEEPS : 1);

        if (best === null || (isRoomy && kept > score)) {
          best = { across, floors: made, score: own };
          score = isRoomy ? kept : 0;
        }
      }
    }
  }

  return (
    best ??
    ({
      across: FLANK.left + from + FLANK.right,
      floors: [],
      score: 0,
    } satisfies Draft)
  );
};
