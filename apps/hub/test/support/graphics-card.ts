import { afterAll } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import {
  BoxGeometry,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";

/** What a card says of each picture once it `breaks`. */
export const BROKE = "The graphics card broke";

const STEP = 100;
const ROOM = 4096;

interface Thing {
  readonly kind: string;
}

type Said = Readonly<Record<string, boolean | number | string>>;

type Value =
  | Said
  | Thing
  | boolean
  | number
  | string
  | readonly number[]
  | null;

const FOUR = [0, 0, 0, 0];

const FACTS = new Map<string, Value>([
  ["SCISSOR_BOX", FOUR],
  ["VERSION", "WebGL 2.0"],
  ["VIEWPORT", FOUR],
]);

const PASSED = new Set(["COMPILE_STATUS", "LINK_STATUS"]);

const SAYS = new Map<string, Value>([
  ["getContextAttributes", { alpha: true, antialias: true }],
  ["getProgramInfoLog", ""],
  ["getShaderInfoLog", ""],
  ["getShaderPrecisionFormat", { precision: 23, rangeMax: 127, rangeMin: 127 }],
]);

const nothing = () => null;

const cardOf = (canvas: EventTarget) => {
  const names: string[] = [];
  const kept = new Set<Thing>();
  let isBroken = false;
  let isLost = false;

  const numberOf = (name: string) => {
    if (!names.includes(name)) {
      names.push(name);
    }

    return (names.indexOf(name) + 1) * STEP;
  };

  const nameOf = (number: number) => names[number / STEP - 1] ?? "";

  const lose = () => {
    isLost = true;
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
  };

  const parameter = (asked: number) =>
    FACTS.get(nameOf(asked)) ?? (nameOf(asked).startsWith("MAX_") ? ROOM : 0);

  const made = (kind: string) => {
    const thing = { kind } satisfies Thing;

    kept.add(thing);

    return thing;
  };

  const answers = new Map<string, () => Value>([
    ["checkFramebufferStatus", () => numberOf("FRAMEBUFFER_COMPLETE")],
    ["getError", () => numberOf("NO_ERROR")],
    ["isContextLost", () => isLost],
  ]);

  const partOf = (name: string) => {
    if (isBroken && name === "clear") {
      throw new Error(BROKE);
    }

    if (/^[A-Z][\dA-Z_]+$/u.test(name)) {
      return numberOf(name);
    }

    if (name === "canvas") {
      return canvas;
    }

    if (name === "getParameter") {
      return parameter;
    }

    if (name === "getProgramParameter") {
      return (_program: Thing, asked: number) => PASSED.has(nameOf(asked)) || 0;
    }

    if (name === "getExtension") {
      return (asked: string) =>
        asked === "WEBGL_lose_context" ? { loseContext: lose } : null;
    }

    if (name.startsWith("create")) {
      return () => made(name.slice("create".length));
    }

    if (name.startsWith("delete")) {
      return (thing: Thing) => {
        kept.delete(thing);
      };
    }

    const says = SAYS.get(name);

    return says === undefined ? (answers.get(name) ?? nothing) : () => says;
  };

  return {
    lose,
    breaks: () => {
      isBroken = true;
    },
    comesBack: () => {
      isLost = false;
      canvas.dispatchEvent(new Event("webglcontextrestored"));
    },
    isLost: () => isLost,
    gl: new Proxy({}, { get: (_, name) => partOf(String(name)) }),
    kept: () =>
      [...Map.groupBy(kept, ({ kind }) => kind)]
        .map(([kind, things]) => `${kind} ${things.length}`)
        .toSorted(),
  };
};

const penOf = (written: string[]) => {
  const pen = {
    font: "10px serif",
    createRadialGradient: () => ({ addColorStop: nothing }),
    fillText: (text: string) => {
      written.push(text);
    },
    measureText: (text: string) => ({
      actualBoundingBoxAscent: 7,
      actualBoundingBoxDescent: 0,
      width: text.length * Number(pen.font.split("px")[0]) * 0.5,
    }),
  };

  return new Proxy(pen, {
    get: (own, name) => {
      const has = new Map(Object.entries(own));

      return has.get(String(name)) ?? nothing;
    },
  });
};

const SIZE = { high: 760, wide: 1000 };

/**
 * A window with a graphics card that draws nothing and counts what is kept on it, and with canvases
 * to paint on. Shaders are not compiled, so only a browser tells whether they are right. While
 * `state.hasCard` is off a canvas has no graphics, as in a browser without WebGL. `leftBehind` is what
 * three.js itself leaves on a card once it drew a box with a shadow and gave all of that back, and
 * `written` is each text that was put on a canvas.
 */
export const graphicsCard = () => {
  const cards: ReturnType<typeof cardOf>[] = [];
  const state = { hasCard: true };
  const contexts = new Map<EventTarget, object>();
  const written: string[] = [];

  const getContext = (
    { canvas }: { readonly canvas: EventTarget },
    kind: string
  ) => {
    const had = contexts.get(canvas);

    if (had !== undefined || (kind !== "2d" && !state.hasCard)) {
      return had ?? null;
    }

    if (kind === "2d") {
      const pen = penOf(written);

      contexts.set(canvas, pen);

      return pen;
    }

    const card = cardOf(canvas);

    cards.push(card);
    contexts.set(canvas, card.gl);

    return card.gl;
  };

  GlobalRegistrator.register({ url: "https://hub.example.com/#/agents" });
  Object.assign(window.happyDOM.settings, { canvasAdapter: { getContext } });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.defineProperty(globalThis, "Path2D", {
    configurable: true,
    value: String,
  });
  Object.defineProperties(HTMLElement.prototype, {
    clientHeight: { configurable: true, value: SIZE.high },
    clientWidth: { configurable: true, value: SIZE.wide },
  });

  afterAll(async () => {
    await GlobalRegistrator.unregister();
  });

  const leftBehind = () => {
    const renderer = new WebGLRenderer({
      canvas: document.createElement("canvas"),
    });

    const root = new Scene();
    const light = new DirectionalLight();
    const box = new Mesh(new BoxGeometry(), new MeshBasicMaterial());

    renderer.shadowMap.enabled = true;
    light.castShadow = true;
    box.castShadow = true;
    root.add(light, box);
    renderer.render(root, new PerspectiveCamera());
    light.shadow.dispose();
    box.geometry.dispose();
    box.material.dispose();
    renderer.dispose();

    return cards.pop()?.kept() ?? [];
  };

  return { cards, leftBehind, state, written };
};
