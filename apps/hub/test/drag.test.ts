import { describe, expect, test } from "bun:test";

import { letGo, moved, pressed, pushedTo } from "@/lib/drag";
import type { Drag, Touch } from "@/lib/drag";

const WIDTH = 390;
const FRAME_MS = 16;

const touchAt = (x: number, y = 500, at = 0, finger = 1) =>
  ({ at, finger, x, y }) satisfies Touch;

const DOWN = pressed(null, touchAt(100));

const NOWHERE = () => 0;

const pushedBy = (steps: readonly number[], gap = FRAME_MS) => {
  let drag: Drag | null = DOWN;
  let x = 100;
  let at = 0;

  for (const step of steps) {
    x += step;
    at += gap;
    drag = moved(drag, touchAt(x, 500, at), NOWHERE);
  }

  if (drag?.is !== "pushing") {
    throw new Error("the finger pushes nothing");
  }

  return { at, drag };
};

const lets = (steps: readonly number[], gap = FRAME_MS, rests = 0) => {
  const { at, drag } = pushedBy(steps, gap);

  return letGo(drag, at + rests, WIDTH);
};

const SLOW_MS = 100;

describe("a finger on the phone's menu", () => {
  test("pushes nothing until it has gone far enough to say which way", () => {
    expect(moved(DOWN, touchAt(107), NOWHERE)).toBe(DOWN);
    expect(moved(DOWN, touchAt(109), NOWHERE)?.is).toBe("pushing");
  });

  test.each([
    ["down", touchAt(103, 520)],
    ["up", touchAt(97, 480)],
    ["as far down as across", touchAt(112, 512)],
  ])("that goes %s scrolls, and pushes nothing from then on", (_, touch) => {
    const drag = moved(DOWN, touch, NOWHERE);

    expect(drag).toBeNull();
    expect(moved(drag, touchAt(300), NOWHERE)).toBeNull();
  });

  test("takes the panel from where it stands, so that it does not jump", () => {
    const drag = moved(DOWN, touchAt(110), () => 60);

    if (drag?.is !== "pushing") {
      throw new Error("the finger pushes nothing");
    }

    expect(pushedTo(drag, 110)).toBe(60);
    expect(pushedTo(drag, 130)).toBe(80);
  });

  test("is the only one that pushes: a second one starts nothing and moves nothing", () => {
    const { drag } = pushedBy([20, 20]);

    expect(pressed(drag, touchAt(300, 200, 40, 2))).toBe(drag);
    expect(moved(drag, touchAt(380, 200, 50, 2), NOWHERE)).toBe(drag);
  });

  test("meets ever more resistance the wrong way", () => {
    const at = [-20, -60, -200, -2000].map((by) => pushedTo({ from: 0 }, by));

    expect(at).toEqual(at.toSorted((one, other) => other - one));
    expect(at[0]).toBeGreaterThan(-20);
    expect(at.at(-1)).toBeGreaterThan(-48);
  });
});

describe("a finger that lets the menu go", () => {
  test("shuts it past a quarter of its width, and leaves it open before that", () => {
    expect(lets([10, 30, 30, 30], SLOW_MS).shuts).toBe(false);
    expect(lets([10, 30, 30, 40], SLOW_MS).shuts).toBe(true);
  });

  test("shuts it with a flick, however short, and opens it again with one the other way", () => {
    expect(lets([12, 12, 12]).shuts).toBe(true);
    expect(lets([60, 60, 60, -15, -15, -15, -15, -15, -15]).shuts).toBe(false);
  });

  test("flicks nothing after it has rested", () => {
    expect(lets([12, 12, 12], FRAME_MS, SLOW_MS).shuts).toBe(false);
  });

  test("has it go on as fast as it went, and never slower than it opens", () => {
    const [slow, fast] = [lets([40, 40, 40], SLOW_MS), lets([40, 40, 40])];

    expect(slow.ms).toBe(320);
    expect(fast.ms).toBeLessThan(slow.ms);
    expect(fast.ms).toBeGreaterThanOrEqual(120);
  });
});
