import { PCFShadowMap, WebGLRenderer } from "three";

import type { Choices } from "@/lib/factory-look";
import type { Change } from "@/world/engine/cast";
import { listen } from "@/world/engine/pointer";
import { createRun } from "@/world/engine/run";
import type { Lit } from "@/world/engine/run";
import type { Target } from "@/world/engine/sight";
import type { Layout, Scene, Skin } from "@/world/engine/types";
import { createWatch } from "@/world/engine/watch";

/** What a world tells the page it is on. */
export interface Told {
  /** The world cannot be drawn any more: it broke, or the graphics card is gone and did not come back. */
  readonly onFail: () => void;
  readonly onOver: (target: Target | null) => void;
  readonly onPick: (target: Target | null) => void;
  /** The first picture is there. */
  readonly onReady: () => void;
}

/** What the last frame took, to hold it to its limits. */
export interface Meter {
  readonly calls: number;
  readonly frames: number;
  /** What our own code took of it, in milliseconds, without the drawing. */
  readonly own: number;
  readonly triangles: number;
}

const REST_MS = 1000 / 31;
const FIRST_MS = 16;
const LONGEST = 0.1;
const COMES_BACK_MS = 8000;
const SHARPEST = 2;

const NOBODY = { walks: new Set<string>() } satisfies Change;

const both = (one: Change, other: Change) =>
  one === "cut" || other === "cut"
    ? "cut"
    : { walks: new Set([...one.walks, ...other.walks]) };

const painted = async () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();

  requestAnimationFrame(() => {
    setTimeout(resolve, 0);
  });
  await promise;
};

interface Picture {
  readonly choices: Choices;
  readonly scene: Scene;
}

/** What a world opens with. */
export interface Start extends Picture {
  readonly lit: Lit;
}

interface Asked extends Picture {
  readonly change: Change;
}

/**
 * Opens the world of `skin` in `holder`, under the names the page has there. It draws only while it is
 * in view, in a `page` that is not hidden. It throws where the browser has no graphics to draw with.
 *
 * What was asked for last and what is drawn are two values, and each picture starts by making the second
 * the first. So a change is not lost at any moment, also while the fonts or the shaders are on their way.
 */
export const openWorld = <Own extends Layout>(
  skin: Skin<Own>,
  holder: HTMLElement,
  start: Start,
  told: Told,
  page: EventTarget & Pick<Document, "hidden"> = document
) => {
  const canvas = document.createElement("canvas");

  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });

  const closing = new AbortController();
  const { signal } = closing;
  let { lit } = start;
  let asked: Asked = { ...start, change: "cut" };
  let ready = asked;
  let drawn: Asked | null = null;
  let isLost = false;
  let isOpen = false;
  let isSeen = true;
  let isSlow = false;
  let isStale = true;
  let last: number | null = null;
  let losing: ReturnType<typeof setTimeout> | undefined;
  let meter: Meter = { calls: 0, frames: 0, own: 0, triangles: 0 };
  let raf = 0;
  let sharpness = 1;
  let size = { high: 0, wide: 0 };
  let waited = 0;

  const run = createRun(skin, holder, start, (target) => {
    canvas.style.cursor = target === null ? "" : "pointer";
    told.onOver(target);
  });

  const sharpen = () => {
    renderer.setPixelRatio(
      Math.min(SHARPEST, window.devicePixelRatio) * sharpness
    );
    renderer.setSize(size.wide, size.high, false);
  };

  const watch = createWatch((step) => {
    if (step === "no shadows") {
      run.simplify();
    } else if (step === "half") {
      sharpness = 0.5;
      sharpen();
    } else {
      isSlow = true;
    }
  });

  const catchUp = () => {
    if (drawn === null || drawn === ready) {
      return;
    }

    const { choices, scene } = drawn;

    drawn = ready;

    if (ready.scene !== scene) {
      run.show(ready.scene, ready.change);
    }

    if (ready.choices !== choices) {
      run.dress(ready.choices);
    }
  };

  const draw = (dt: number) => {
    const begun = performance.now();

    catchUp();
    run.draw(dt);

    const own = performance.now() - begun;

    renderer.info.reset();
    renderer.render(run.root, run.camera);
    isStale = false;

    const { calls, triangles } = renderer.info.render;

    meter = { calls, own, triangles, frames: meter.frames + 1 };
  };

  const isInView = () => isSeen && !page.hidden && size.wide > 0;
  const canDraw = () => isOpen && !isLost && isInView();

  const wake = () => {
    if (raf === 0 && canDraw()) {
      raf = requestAnimationFrame(frame);
    }
  };

  const touch = () => {
    isStale = true;
    wake();
  };

  const goOn = (at: number) => {
    if (!canDraw()) {
      last = null;

      return;
    }

    const ms = last === null ? FIRST_MS : at - last;

    if (last !== null && !lit.isStill) {
      watch.frame(ms);
    }

    last = at;
    waited += ms;

    const isBusy = run.step(Math.min(LONGEST, ms / 1000));
    const isDue = (isBusy && !isSlow) || isStale || waited >= REST_MS;
    const isLive = isBusy || isStale || !lit.isStill;

    if (isDue && isLive) {
      draw(Math.min(LONGEST, waited / 1000));
      waited = 0;
    }

    if (isBusy || !lit.isStill) {
      wake();
    } else {
      last = null;
    }
  };

  const fail = () => {
    if (!signal.aborted) {
      told.onFail();
    }
  };

  const trying = async (work: () => Promise<void> | void) => {
    try {
      await work();
    } catch (error) {
      if (!signal.aborted) {
        isOpen = false;
        reportError(error);
        fail();
      }
    }
  };

  const frame = (at: number) => {
    raf = 0;
    void trying(() => {
      goOn(at);
    });
  };

  const since = (change: Change) => {
    if (!isOpen) {
      return "cut";
    }

    return asked === drawn ? change : both(asked.change, change);
  };

  const ask = async (
    next: Partial<Picture>,
    change: Change,
    ...others: readonly Promise<void>[]
  ) => {
    const own = { ...asked, ...next, change: since(change) };

    asked = own;
    await Promise.all([skin.ready(own.scene, own.choices), ...others]);

    if (!signal.aborted && asked === own) {
      ready = own;
      touch();
    }
  };

  const measure = () => {
    const { clientHeight: high, clientWidth: wide } = holder;

    if (wide === 0 || (wide === size.wide && high === size.high)) {
      return;
    }

    size = { high, wide };
    sharpen();
    run.resize(wide, high);

    if (isOpen && canDraw()) {
      draw(0);
    }

    touch();
  };

  const begin = async () => {
    await skin.ready(start.scene, start.choices);

    if (signal.aborted) {
      return;
    }

    measure();
    drawn = ready;
    run.open(ready.scene, ready.choices);
    run.draw(0);
    await renderer.compileAsync(run.root, run.camera);

    if (!signal.aborted) {
      isOpen = true;
      draw(0);
      told.onReady();
      touch();
    }
  };

  const sizes = new ResizeObserver(() => {
    void trying(measure);
  });

  const views = new IntersectionObserver((entries) => {
    isSeen = entries.at(-1)?.isIntersecting ?? true;
    last = null;
    wake();
  });

  const close = () => {
    if (signal.aborted) {
      return;
    }

    closing.abort();
    cancelAnimationFrame(raf);
    clearTimeout(losing);
    sizes.disconnect();
    views.disconnect();
    run.close();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  };

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.info.autoReset = false;
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.touchAction = "pan-y";
  holder.prepend(canvas);

  listen(
    canvas,
    {
      onDrag: (dx, dy) => {
        run.drag(dx, dy);
        touch();
      },
      onLetGo: () => {
        run.letGo();
        touch();
      },
      onOver: (at) => {
        run.over(at);
        touch();
      },
      onPick: (x, y) => {
        told.onPick(run.under(x, y));
      },
    },
    signal
  );

  canvas.addEventListener(
    "webglcontextlost",
    () => {
      isLost = true;
      losing = setTimeout(fail, COMES_BACK_MS);
    },
    { signal }
  );

  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      isLost = false;
      last = null;
      clearTimeout(losing);
      touch();
    },
    { signal }
  );

  page.addEventListener(
    "visibilitychange",
    () => {
      last = null;
      watch.forget();
      wake();
    },
    { signal }
  );

  sizes.observe(holder);
  views.observe(holder);
  void trying(begin);

  return {
    close,
    cut: () => {
      run.cut();
      touch();
    },
    dress: async (next: Choices) => {
      if (next !== asked.choices) {
        await ask({ choices: next }, NOBODY, painted());
      }
    },
    light: (next: Lit) => {
      lit = next;
      run.light(next);
      touch();
    },
    look: (target: Target | null) => {
      run.look(target);
      touch();
    },
    mark: (keys: ReadonlySet<string>) => {
      run.mark(keys);
      touch();
    },
    meter: () => meter,
    outline: (id: string | null) => {
      run.outline(id);
      touch();
    },
    rename: () => {
      run.rename();
      touch();
    },
    show: async (scene: Scene, change: Change) => {
      await ask({ scene }, change);
    },
  };
};

/**
 * A world that is open on a page. `dress` puts on other tones, characters or words with nothing moved
 * and the camera where it is. The page is painted before it, so that what a person types or presses
 * shows at once, and of quick changes only the last is built. `look` goes to somebody or to a place, or
 * with null back to where all is in view, and `cut` has the camera there at once. `outline` draws a line
 * round a place, or round none. `rename` is for when the names over it say something else.
 */
export type OpenWorld = ReturnType<typeof openWorld>;
