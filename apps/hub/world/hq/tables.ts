import type { Room } from "@/world/engine/types";
import { FORMS, LEAST, LIFT, longerBy, ROOM } from "@/world/hq/floor";
import type { FormId, Table } from "@/world/hq/floor";

const BACK = 1.6;
const EDGE = 0.4;
const APART = 0.5;
const BETWEEN = 0.6;
const FEW = 6;

/** How many of a machine need each kind of place. */
export type Need = Readonly<Record<"front" | "rest" | "work", number>>;

/** A machine with what its people need. */
export interface Own {
  readonly need: Need;
  readonly room: Room;
  readonly standing: Room["kind"];
}

type Sized = Omit<Table, "x" | "z">;

const sized = (
  name: string,
  form: FormId,
  seats: number = FORMS[form].most,
  isFirst = true
) =>
  ({
    form,
    isFirst,
    name,
    seats,
    d: FORMS[form].d,
    w: FORMS[form].w + (form === "long" ? longerBy(seats) : 0),
  }) satisfies Sized;

const small = (name: string) => {
  let sum = 0;

  for (const letter of name) {
    sum += letter.codePointAt(0) ?? 0;
  }

  return (sum % 2 === 0 ? "high" : "bench") satisfies FormId;
};

const tablesOf = ({ need: { work }, room: { name }, standing }: Own) => {
  if (standing === "off") {
    return [sized(name, "dust")];
  }

  if (work <= FORMS.high.most) {
    return [sized(name, small(name))];
  }

  if (work <= FEW) {
    return [sized(name, "long", FEW)];
  }

  const tables = [sized(name, "ring")];

  for (let left = work - FORMS.ring.most; left > 0; left -= FORMS.long.most) {
    const seats = Math.min(FORMS.long.most, Math.max(FEW, left + (left % 2)));

    tables.push(sized(name, "long", seats, false));
  }

  return tables;
};

const SPOTS = {
  dust: { x: 14.75, z: 2.1 },
  high: { x: 1.8, z: 2.4 },
  long: { x: 7.95, z: 3.6 },
  ring: { x: 3.2, z: 6 },
} as const;

const OPEN = ["ring", "long", "high"] as const;

/**
 * The tables of up to three machines that are on and one that is off, each at its own place on the
 * least floor, or null where they need more than that has.
 */
export const homeOf = (machines: readonly Own[]) => {
  const off = machines.filter(({ standing }) => standing === "off");

  const open = machines
    .filter(({ standing }) => standing !== "off")
    .toSorted((one, other) => other.need.work - one.need.work);

  const isHome =
    off.length <= 1 &&
    open.length <= OPEN.length &&
    open.every(({ need }, at) => {
      const form = OPEN[at];

      return (
        form !== undefined &&
        need.work <= (form === "long" ? FEW : FORMS[form].most)
      );
    });

  if (!isHome) {
    return null;
  }

  return [
    ...open.map(({ room: { name } }, at) => {
      const form = OPEN[at] ?? "high";

      return {
        ...sized(name, form, form === "long" ? FEW : FORMS[form].most),
        ...SPOTS[form],
      } satisfies Table;
    }),
    ...off.map(
      ({ room: { name } }) =>
        ({ ...sized(name, "dust"), ...SPOTS.dust }) satisfies Table
    ),
  ];
};

interface Row {
  readonly tables: Sized[];
  readonly z: number;
  d: number;
  w: number;
}

const rightOf = (z: number, wide: number, room: number) => {
  if (z < ROOM.z) {
    return wide - LIFT.side - LIFT.w / 2 - 0.3;
  }

  return z < ROOM.z + ROOM.d + 0.4
    ? wide - ROOM.side - room - EDGE
    : wide - EDGE;
};

/** The tables in the order they are put down: the low ones at the back, and what is off behind the glass room. */
export const inOrder = (machines: readonly Own[]) => {
  const tables = machines.flatMap(tablesOf);
  const hidden = tables.find(({ form }) => form === "dust") ?? null;

  return {
    hidden,
    rest: tables
      .filter((table) => table !== hidden)
      .toSorted((one, other) => one.d - other.d),
  };
};

/** Puts the tables down in rows on a floor that is `wide`, or hands back null where one is too wide for it. */
export const rowsOn = (
  { hidden, rest }: ReturnType<typeof inOrder>,
  wide: number,
  room: number
) => {
  const rows: Row[] = [];

  for (const table of rest) {
    const row = rows.at(-1);

    if (
      row !== undefined &&
      EDGE + row.w + APART + table.w <= rightOf(row.z, wide, room)
    ) {
      row.tables.push(table);
      row.w += APART + table.w;
      row.d = Math.max(row.d, table.d);
    } else {
      const z = row === undefined ? BACK : row.z + row.d + BETWEEN;

      if (EDGE + table.w > rightOf(z, wide, room)) {
        return null;
      }

      rows.push({ d: table.d, tables: [table], w: table.w, z });
    }
  }

  const tables = rows.flatMap(({ d, tables: own, w, z }, at) => {
    const spare = rightOf(z, wide, room) - EDGE - w;
    const gap = Math.min(1.3, spare / (own.length + 1));
    let x = EDGE + (spare - gap * (own.length - 1)) / 2;

    return own.map((table, index) => {
      const off = ((d - table.d) / 2) * ((index + at) % 2 === 0 ? 0.7 : -0.7);
      const put = { ...table, x: x + table.w / 2, z: z + d / 2 + off };

      x += table.w + APART + gap;

      return put satisfies Table;
    });
  });

  const last = rows.at(-1);

  return {
    deep: last === undefined ? 0 : last.z + last.d,
    tables:
      hidden === null
        ? tables
        : [
            ...tables,
            {
              ...hidden,
              x: wide - LEAST.w + SPOTS.dust.x,
              z: SPOTS.dust.z,
            } satisfies Table,
          ],
  };
};

/** The one table of a house that nobody works in yet. */
export const FREE = [
  { ...sized("", "free"), x: 5.9, z: 5.3 },
] as const satisfies readonly Table[];
