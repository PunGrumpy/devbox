import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { createStage } from "@/lib/stage";
import type { StageControl } from "@/lib/stage";

const ROOM = { height: 700, width: 1000 };
const MAP = { height: 600, width: 900 };

const NONE = { picks: 0, zoom: 100 };

let control: StageControl | null = null;
let seen = { ...NONE };

const sized = (names: readonly [string, string], { height, width } = ROOM) => {
  const [tall, wide] = names;
  const element = document.createElement("div");

  Object.defineProperties(element, {
    [tall]: { value: height },
    [wide]: { value: width },
  });

  return element;
};

const staged = (map = MAP) => {
  const room = sized(["clientHeight", "clientWidth"]);
  const ground = sized(["offsetHeight", "offsetWidth"], map);
  const icon = document.createElement("a");

  ground.append(icon);
  room.append(ground);
  document.body.append(room);
  icon.addEventListener("click", () => {
    seen.picks += 1;
  });
  control = createStage({
    room,
    map: ground,
    onLetGo: () => {
      seen.picks -= 1;
    },
    onZoom: (zoom) => {
      seen.zoom = zoom;
    },
  });

  return { ground, icon, room };
};

const hand = (on: Element, name: string, x = 0, y = 0) =>
  on.dispatchEvent(
    new PointerEvent(name, {
      bubbles: true,
      button: 0,
      cancelable: true,
      clientX: x,
      clientY: y,
      isPrimary: true,
      pointerId: 1,
    })
  );

beforeAll(() => {
  GlobalRegistrator.register({ height: 768, width: 1280 });
});

afterEach(() => {
  control?.stop();
  control = null;
  seen = { ...NONE };
  document.body.replaceChildren();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

test("leaves a phone's map at once, with nothing of the stage still moving", () => {
  const { ground } = staged();

  control?.zoomBy(1);
  expect(ground.dataset).toHaveProperty("glide");

  control?.stop();
  expect(ground.dataset).not.toHaveProperty("glide");
  expect(ground.style.transform).toBe("");
});

describe("a hand on the stage", () => {
  test("drags the map with it, and picks nothing where it lets go", () => {
    const { ground, icon, room } = staged();
    const before = ground.style.transform;

    hand(icon, "pointerdown", 100, 100);
    hand(room, "pointermove", 160, 100);
    hand(room, "pointerup", 160, 100);

    const isLeft = icon.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true })
    );

    expect(ground.style.transform).not.toBe(before);
    expect(isLeft).toBe(false);
    expect(seen.picks).toBe(0);
  });

  test("that shakes a little still picks, and moves nothing", () => {
    const { ground, icon, room } = staged();
    const before = ground.style.transform;

    hand(icon, "pointerdown", 100, 100);
    hand(room, "pointermove", 102, 101);
    hand(room, "pointerup", 102, 101);
    icon.click();

    expect(ground.style.transform).toBe(before);
    expect(seen.picks).toBe(1);
  });

  test("lets go of what is picked with a press where nothing is", () => {
    staged().room.click();
    expect(seen.picks).toBe(-1);
  });

  test("leaves the map where it was once the page scrolls with the finger", () => {
    const { ground, icon, room } = staged();
    const before = ground.style.transform;

    hand(icon, "pointerdown", 100, 300);
    hand(room, "pointermove", 102, 280);
    expect(ground.style.transform).not.toBe(before);

    hand(room, "pointercancel", 102, 280);
    hand(room, "pointermove", 102, 200);
    expect(ground.style.transform).toBe(before);
  });
});

const wheel = (on: Element, deltaY: number, ctrlKey = false) => {
  const event = new WheelEvent("wheel", {
    deltaY,
    bubbles: true,
    cancelable: true,
  });

  Object.defineProperty(event, "ctrlKey", { value: ctrlKey });
  on.dispatchEvent(event);

  return event.defaultPrevented;
};

describe("the wheel", () => {
  test("zooms with Control or Command, and keeps the page's own size", () => {
    const { room } = staged();

    expect(wheel(room, -100, true)).toBe(true);
    expect(seen.zoom).toBeGreaterThan(110);
  });

  test("is the page's where all of the map shows", () => {
    expect(wheel(staged().room, 100)).toBe(false);
  });
});
