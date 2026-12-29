import "./look.css";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { RefObject } from "react";

import { hub } from "@/components/factory-hub";
import { HandsProvider, useHandsOn } from "@/components/look-hands";
import { Choices, Part, Segments } from "@/components/look-parts";
import {
  CastPart,
  MachinesPart,
  PacePart,
  PetPart,
  SignPart,
} from "@/components/look-world";
import { useLit } from "@/components/use-lit";
import { useKeptLook } from "@/components/use-look";
import type { Camera } from "@/components/use-looking";
import type { Piece } from "@/lib/factory";
import { baseOf, factoryLook, presetOf, PRESETS } from "@/lib/factory-look";
import type { FactoryLook } from "@/lib/factory-look";
import type { Machine } from "@/lib/machines";
import type { Target } from "@/world/engine/sight";
import { CHOICES } from "@/world/every";

const PICTURE = { height: 64, width: 320 };

const TABLES = [
  [34, 26],
  [34, 38],
  [136, 26],
  [238, 26],
  [238, 38],
] as const;

const PlanPicture = () => (
  <svg
    aria-hidden="true"
    className="look-picture"
    data-picture="plan"
    viewBox={`0 0 ${PICTURE.width} ${PICTURE.height}`}
  >
    {[16, 118, 220].map((x) => (
      <rect height={36} key={x} rx={5} width={84} x={x} y={14} />
    ))}
    {TABLES.map(([x, y]) => (
      <path d={`M${x} ${y}h48`} key={`${x} ${y}`} />
    ))}
  </svg>
);

type Preset = (typeof PRESETS)[number];

interface CardProps {
  isOwn: boolean;
  now: number;
  preset: Preset;
}

const Card = ({ isOwn, now, preset: { id, look, name } }: CardProps) => {
  const { isNight } = useLit(look, now);

  return (
    <>
      {id === "plan" ? (
        <PlanPicture />
      ) : (
        <span
          aria-hidden="true"
          className="look-picture"
          data-picture={`${id}-${isNight ? "night" : "day"}`}
        />
      )}
      <span className="look-name text-xs">
        <span className="font-heading truncate">{name}</span>
        {isOwn ? <span className="text-muted shrink-0">Yours</span> : null}
      </span>
    </>
  );
};

const LIGHTS = [
  { id: "page", name: "As the page" },
  { id: "clock", name: "By the clock" },
  { id: "day", name: "Day" },
  { id: "night", name: "Night" },
] as const satisfies readonly {
  readonly id: FactoryLook["light"];
  readonly name: string;
}[];

interface PanelProps {
  /** What a person pressed in the world last. */
  asked: Target | null;
  machines: readonly Machine[];
  /** All the work there is, whose agents are in the world. */
  pieces: readonly Piece[];
}

interface OfWorldProps extends PanelProps {
  kept: FactoryLook;
}

const OfWorld = ({ asked, kept, machines, pieces }: OfWorldProps) => {
  const of = CHOICES[kept.world];

  return of === null ? null : (
    <div className="look-parts">
      <Part title="Light">
        <Segments
          label="Light"
          lookWith={(look, { id }) => ({ ...look, light: id })}
          options={LIGHTS}
          picked={kept.light}
          step="light"
        />
        {kept.light === "clock" ? (
          <p className="text-muted text-xs">Day is from 6:00 to 18:00.</p>
        ) : null}
      </Part>
      <SignPart kept={kept} of={of} />
      <CastPart asked={asked} kept={kept} of={of} pieces={pieces} />
      <MachinesPart asked={asked} kept={kept} machines={machines} of={of} />
      <PetPart kept={kept} of={of} />
      <PacePart kept={kept} />
    </div>
  );
};

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLInputElement && target.type === "text";

const isUndo = ({ ctrlKey, key, metaKey, shiftKey, target }: KeyboardEvent) =>
  key === "z" && ctrlKey !== metaKey && !shiftKey && !isTyping(target);

const usePanelKeys = (onDone: () => void, onUndo: () => void) => {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) {
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      onDone();
    } else if (isUndo(event)) {
      event.preventDefault();
      onUndo();
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);
};

const useAsked = (
  panel: RefObject<HTMLElement | null>,
  asked: Target | null
) => {
  const seen = useRef(asked);

  useEffect(() => {
    if (asked !== null && asked !== seen.current) {
      const kind = asked.kind === "folk" ? "cast" : "machines";

      const picked = panel.current?.querySelector<HTMLElement>(
        `[data-of="${kind}"] input:checked`
      );

      picked?.focus({ preventScroll: true });
      picked?.closest("section")?.scrollIntoView({ block: "nearest" });
    }

    seen.current = asked;
  }, [asked, panel]);
};

const VIEW_CHANGES = ["resize", "scroll"] as const;

const useKeyboardRoom = (panel: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const view = window.visualViewport;
    const leaving = new AbortController();

    const make = () => {
      const high = view?.height ?? window.innerHeight;
      const under = window.innerHeight - high - (view?.offsetTop ?? 0);

      panel.current?.style.setProperty("--under", `${Math.max(0, under)}px`);
      panel.current?.style.setProperty("--view", `${high}px`);
    };

    make();

    for (const change of VIEW_CHANGES) {
      view?.addEventListener(change, make, {
        signal: leaving.signal,
      });
    }

    return () => {
      leaving.abort();
    };
  }, [panel]);
};

interface LookPanelProps extends PanelProps {
  camera: Camera;
  /** The id by which the button that opens this names it. */
  id: string;
  now: number;
  onDone: () => void;
}

/**
 * How the Factory is drawn, in the place of the card and the list so that the world stays in view. It
 * starts from a preset, and the world shows a change while a person points at it. Each change is kept
 * as soon as it is made, so there is nothing to save, and Undo takes back any of them.
 */
export const LookPanel = ({
  camera,
  id,
  now,
  onDone,
  ...props
}: LookPanelProps) => {
  const { SMALL_ACTION } = hub();
  const heading = useId();
  const panel = useRef<HTMLElement>(null);
  const [said, setSaid] = useState("");
  const { canUndo, kept } = useKeptLook();
  const { hands, on } = useHandsOn(camera);
  const base = baseOf(kept);
  const isOwn = presetOf(kept) === null;

  const onUndo = () => {
    if (canUndo) {
      factoryLook.undo();
      camera.go(null);
      setSaid("The last change is taken back.");
    }
  };

  const onReset = () => {
    if (isOwn) {
      factoryLook.choose(base.look);
      camera.go(null);
      setSaid(`Back to ${base.name}. Undo takes that back.`);
    }
  };

  usePanelKeys(onDone, onUndo);
  useAsked(panel, props.asked);
  useKeyboardRoom(panel);

  const focusFirst = useEffectEvent(() => {
    panel.current
      ?.querySelector<HTMLElement>("input:checked")
      ?.focus({ preventScroll: true });
  });

  useEffect(() => {
    focusFirst();
  }, []);

  useEffect(
    () => () => {
      camera.go(null);
    },
    [camera]
  );

  return (
    <section
      {...on}
      aria-labelledby={heading}
      className="look"
      id={id}
      ref={panel}
    >
      <header className="look-head">
        <h2 className="font-heading text-sm" id={heading}>
          Look
        </h2>
        <span className="ml-auto flex gap-2">
          <button
            aria-disabled={!canUndo}
            className={SMALL_ACTION}
            onClick={onUndo}
            type="button"
          >
            Undo
          </button>
          <button
            aria-disabled={!isOwn}
            className={SMALL_ACTION}
            onClick={onReset}
            type="button"
          >
            Reset
          </button>
          <button className={SMALL_ACTION} onClick={onDone} type="button">
            Done
          </button>
        </span>
        <output className="sr-only">{said}</output>
      </header>
      <HandsProvider value={hands}>
        <Choices
          className="look-presets"
          label="Presets"
          lookWith={(_look, { look }) => look}
          options={PRESETS}
          picked={base.id}
          step="preset"
          target={null}
        >
          {(preset) => (
            <Card
              isOwn={isOwn && preset.id === base.id}
              now={now}
              preset={preset}
            />
          )}
        </Choices>
        <OfWorld {...props} kept={kept} />
      </HandsProvider>
    </section>
  );
};
