import { lstatSync, readlinkSync } from "node:fs";
import path from "node:path";

import type { NotMoved } from "@devbox/daemon/skills.ts";
import { Output, plural } from "@devbox/machine/output.ts";
import { Disk } from "@devbox/machine/safe-folder.ts";
import { moment } from "@devbox/machine/signed.ts";
import { ASIDE_DAYS } from "@devbox/machine/skill-aside.ts";
import type { AsideTold } from "@devbox/machine/skill-aside.ts";
import { Effect, Result } from "effect";

import { isIn, itself, realOf } from "../clean/folder.ts";
import {
  countedBy,
  countingFrom,
  goesAt,
  isOver,
  Uptime,
} from "./aside-days.ts";
import type { Now } from "./aside-days.ts";
import { forgetChosen, forgetLocked, keepPressed } from "./aside-lists.ts";
import type { Plan } from "./aside-plan.ts";
import {
  daysIn,
  dropBeside,
  dropGone,
  expire,
  hasStore,
  inStore,
  putBack,
  recordsIn,
  takeAside,
  writeDays,
  writeRecord,
} from "./aside-store.ts";
import type { AsideRecord, Store } from "./aside-store.ts";
import { defaultClaudeHome } from "./instructions.ts";
import { holdPressed, pressedText, readPressed } from "./pressed-links.ts";
import type { Pressed } from "./pressed-links.ts";
import { skillsDir } from "./skill-links.ts";

/** A skill to take off: its name, where it came from, and what goes with it. */
export interface Going {
  readonly name: string;
  readonly source: string | null;
  readonly plan: Plan;
}

/** A skill that was taken off, as the list of a machine has it. */
export interface AsideHere {
  readonly id: string;
  readonly name: string;
  readonly source: string | null;
  readonly goes: string;
}

const pressedOf = (pressed: Pressed, { folders, links }: Plan) =>
  [...pressed].flatMap(([home, some]) => {
    const dir = realOf(skillsDir(home));

    return [...some].flatMap(([name, to]) => {
      const at = path.join(dir, name);
      const goes = path.resolve(to);

      return links.some((link) => link.at === at) ||
        folders.some((folder) => isIn(goes, folder))
        ? [{ home, name, to }]
        : [];
    });
  });

const recordFor = (
  { name, plan, source }: Going,
  pressed: Pressed,
  taken: Pick<AsideRecord, "at" | "day" | "owes">
) =>
  ({
    ...taken,
    name,
    source,
    state: "taking",
    folders: plan.folders.map((from, slot) => ({
      from,
      ino: lstatSync(from).ino,
      slot: String(slot),
    })),
    links: plan.links.map(({ at, home }) => ({
      at,
      home,
      to: readlinkSync(at),
    })),
    pressed: pressedOf(pressed, plan),
  }) satisfies AsideRecord;

const nowHere = Effect.gen(function* () {
  const { wall } = yield* moment;
  const uptime = yield* Uptime;

  return { wall, up: uptime() } satisfies Now;
});

const countIn = (store: Store, now: Now) => {
  const last = daysIn(store);

  const counted =
    last === null
      ? countingFrom(
          Math.max(0, ...recordsIn(store).map(({ record }) => record.day)),
          now
        )
      : countedBy(last, now);

  if (counted !== last) {
    writeDays(store, counted);
  }

  return counted;
};

const sweep = (store: Store, now: Now) => {
  const counted = countIn(store, now);

  if (counted.days === counted.swept) {
    return 0;
  }

  const over = recordsIn(store).filter(
    ({ id, record }) =>
      isOver(record, counted, now.wall) && expire(store, id, record)
  );

  writeDays(store, { ...counted, swept: counted.days });

  return over.length;
};

/** What was taken off this machine and can be put back, the newest first. */
export const asideHere = (data: string) =>
  Effect.map(Disk, (disk) => {
    const found = hasStore(data)
      ? inStore(data, disk, false, (store) => {
          const counted = daysIn(store);

          return recordsIn(store).flatMap(({ id, record }) => {
            const { at, day, name, source, state } = record;

            const goes = goesAt(
              record,
              counted ?? {
                boot: null,
                days: day,
                steady: 0,
                swept: 0,
                wall: at,
              }
            );

            return state === "aside"
              ? [
                  {
                    id,
                    name,
                    source,
                    goes: new Date(goes).toISOString(),
                  } satisfies AsideHere,
                ]
              : [];
          });
        })
      : null;

    return found ?? [];
  });

const without = ({ owes }: AsideRecord, what: AsideRecord["owes"][number]) =>
  owes.filter((each) => each !== what);

const finishLists = (
  home: string,
  data: string,
  id: string,
  record: AsideRecord
) =>
  Effect.gen(function* () {
    const disk = yield* Disk;
    yield* forgetChosen(home, data, record);

    inStore(data, disk, false, (store) => {
      writeRecord(store, id, { ...record, owes: without(record, "lists") });
    });
  }).pipe(Effect.ignore);

const moveAside = (data: string, going: Going, owes: AsideRecord["owes"]) =>
  Effect.gen(function* () {
    const pressed = readPressed(data);

    if (Result.isFailure(pressed)) {
      return Result.fail<NotMoved>("unreadable");
    }

    const disk = yield* Disk;
    const now = yield* nowHere;

    const went = inStore(data, disk, true, (store) =>
      takeAside(
        store,
        recordFor(going, pressed.success, {
          at: now.wall,
          day: countIn(store, now).days,
          owes,
        })
      )
    );

    return went?.kind === "aside"
      ? Result.succeed(went)
      : Result.fail<NotMoved>(went?.kind === "halfway" ? "halfway" : "failed");
  });

/**
 * Moves a skill aside, with every link that led to it, and takes it out of the lists of devbox. It is
 * all of it or none, and a list that cannot be written is one `settleAside` writes later. The caller
 * holds the file of pressed links.
 */
export const takeOff = (home: string, data: string, going: Going) =>
  Effect.gen(function* () {
    const went = yield* moveAside(data, going, ["lists", "lock"]);

    if (Result.isFailure(went)) {
      return Result.fail(went.failure);
    }

    const { id, record } = went.success;
    yield* finishLists(home, data, id, record);

    return Result.succeed<AsideTold>({
      act: "off",
      links: record.links.length,
      left: 0,
    });
  });

/**
 * Moves a skill aside that `devbox up` takes off, all of it or none, and says whether it did. The caller
 * keeps the lists of devbox and the lock of `npx skills`.
 */
export const setAside = (data: string, going: Going) =>
  Effect.gen(function* () {
    const isHeld = (yield* holdPressed(data, true)) === null;

    return isHeld && Result.isSuccess(yield* moveAside(data, going, []));
  }).pipe(Effect.scoped);

const isOwnText = (
  data: string,
  { at, home, to }: AsideRecord["links"][number]
) =>
  home !== null &&
  to === path.join(skillsDir(defaultClaudeHome(data)), path.basename(at));

const bringBack = (data: string, id: string, record: AsideRecord) =>
  Effect.gen(function* () {
    const disk = yield* Disk;

    const textOf = (link: AsideRecord["links"][number]) =>
      isOwnText(data, link) ? pressedText(data, link.to) : link.to;

    const again = [
      ...record.pressed,
      ...record.links.flatMap((link) =>
        link.home !== null && isOwnText(data, link)
          ? [
              {
                home: link.home,
                name: path.basename(link.at),
                to: textOf(link),
              },
            ]
          : []
      ),
    ].filter(
      ({ home, name }) => itself(path.join(skillsDir(home), name)) === null
    );

    yield* keepPressed(data, again);

    return inStore(data, disk, false, (store) =>
      putBack(store, id, record, textOf)
    );
  });

const isTaken = ({ folders, links }: AsideRecord) =>
  folders.length > 0
    ? folders.some(({ from }) => itself(from) !== null)
    : links.every(({ at }) => itself(at) !== null);

/**
 * Puts the skill `id` back where it was, with its links. Where something has its name by now, nothing
 * comes back. The links devbox made for it, while it was chosen, come back as ones a press made, since
 * it is not chosen any more. The caller holds the file of pressed links.
 */
export const putSkillBack = (data: string, id: string) =>
  Effect.gen(function* () {
    if (Result.isFailure(readPressed(data))) {
      return Result.fail<NotMoved>("unreadable");
    }

    const disk = yield* Disk;

    const found = inStore(data, disk, false, (store) =>
      recordsIn(store).find((each) => each.id === id)
    );

    if (found?.record.state !== "aside") {
      return Result.fail<NotMoved>("changed");
    }

    if (isTaken(found.record)) {
      return Result.fail<NotMoved>("taken");
    }

    const backing = { ...found.record, state: "backing" } satisfies AsideRecord;

    const write = (record: AsideRecord) =>
      inStore(data, disk, false, (store) => {
        writeRecord(store, id, record);

        return true;
      }) ?? false;

    if (!write(backing)) {
      return Result.fail<NotMoved>("failed");
    }

    const came = yield* Effect.result(bringBack(data, id, backing));

    if (Result.isFailure(came)) {
      return Result.fail<NotMoved>(
        write(found.record) ? "unwritten" : "halfway"
      );
    }

    return came.success === null
      ? Result.fail<NotMoved>("halfway")
      : Result.succeed<AsideTold>({
          act: "back",
          links: came.success.links,
          left: came.success.left,
        });
  });

const settleOne = (
  home: string,
  data: string,
  { id, record }: { readonly id: string; readonly record: AsideRecord }
) =>
  Effect.gen(function* () {
    const disk = yield* Disk;

    if (record.state === "taking") {
      inStore(data, disk, false, (store) => putBack(store, id, record));
    } else if (record.state === "backing") {
      yield* Effect.ignore(bringBack(data, id, record));
    } else {
      inStore(data, disk, false, (store) => {
        dropBeside(store, id, record);
      });

      if (record.owes.includes("lists")) {
        yield* finishLists(home, data, id, record);
      }
    }
  });

/**
 * Finishes what a run that ended halfway began: a skill it was taking off is put back, and one it was
 * putting back is there after. Once a day it deletes what was taken off 30 days ago. The caller holds
 * the file of pressed links.
 */
export const settleHeld = (home: string, data: string) =>
  Effect.gen(function* () {
    const disk = yield* Disk;

    const records =
      inStore(data, disk, false, (store) => {
        dropGone(store);

        return recordsIn(store);
      }) ?? [];

    for (const each of records) {
      yield* settleOne(home, data, each);
    }

    const now = yield* nowHere;
    const over = inStore(data, disk, false, (store) => sweep(store, now)) ?? 0;

    if (over > 0) {
      const out = yield* Output;

      yield* out.log(
        `skills: deleted ${plural(over, "skill")} taken off ${ASIDE_DAYS} days ago`
      );
    }
  });

/** `settleHeld` on a machine that ever took a skill off. With `waits`, it waits for a press that goes on. */
export const settleAside = (home: string, data: string, waits: boolean) =>
  Effect.gen(function* () {
    if (hasStore(data) && (yield* holdPressed(data, waits)) === null) {
      yield* settleHeld(home, data);
    }
  }).pipe(Effect.scoped);

/** Has `npx skills` forget each skill that was taken off, and says whether none is left to forget. */
export const forgetAside = (home: string, data: string) =>
  Effect.gen(function* () {
    const disk = yield* Disk;

    const owing = (
      hasStore(data) ? inStore(data, disk, false, recordsIn) : null
    )?.filter(
      ({ record }) => record.state === "aside" && record.owes.includes("lock")
    );

    let isDone = true;

    for (const { id, record } of owing ?? []) {
      if (!(yield* forgetLocked(home, data, record.name))) {
        isDone = false;
        continue;
      }

      yield* Effect.scoped(
        Effect.map(holdPressed(data, true), (held) => {
          inStore(data, disk, false, (store) => {
            const now = recordsIn(store).find((each) => each.id === id);

            if (held === null && now?.record.state === "aside") {
              writeRecord(store, id, {
                ...now.record,
                owes: without(now.record, "lock"),
              });
            }
          });
        })
      );
    }

    return isDone;
  });
