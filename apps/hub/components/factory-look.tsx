import { useEffect, useEffectEvent, useId, useRef } from "react";

import { hub } from "@/components/factory-hub";
import { useLook } from "@/components/use-look";
import { factoryLook, presetOf, PRESETS } from "@/lib/factory-look";
import type { PresetId } from "@/lib/factory-look";

const PICTURE = { height: 200, width: 320 };

const TABLES = [
  [34, 58],
  [34, 82],
  [142, 58],
  [250, 58],
  [250, 82],
] as const;

const PlanPicture = () => (
  <svg
    aria-hidden="true"
    className="factory-preset-plan"
    viewBox={`0 0 ${PICTURE.width} ${PICTURE.height}`}
  >
    <path d="M16 158h288M160 24v134M52 116v42M268 116v42" />
    {[16, 118, 220].map((x) => (
      <rect height={76} key={x} rx={6} width={84} x={x} y={40} />
    ))}
    {TABLES.map(([x, y]) => (
      <path
        d={`M${x} ${y}h48M${x + 6} ${y}v7M${x + 42} ${y}v7`}
        key={`${x} ${y}`}
      />
    ))}
    {[62, 118, 174, 230].map((x) => (
      <path d={`M${x} 158v-16h22v16`} key={x} />
    ))}
  </svg>
);

const Picture = ({ id }: { id: PresetId }) =>
  id === "plan" ? (
    <PlanPicture />
  ) : (
    <span aria-hidden="true" className="factory-preset-market" />
  );

interface LookPanelProps {
  /** The id by which the button that opens this names it. */
  id: string;
  onDone: () => void;
}

/**
 * How the Factory is drawn, in the place of the card and the list so that the world stays in view. A
 * preset is on as soon as it is picked, so there is nothing to save.
 */
export const LookPanel = ({ id, onDone }: LookPanelProps) => {
  const { SMALL_ACTION } = hub();
  const heading = useId();
  const panel = useRef<HTMLElement>(null);
  const preset = presetOf(useLook());

  const focusFirst = useEffectEvent(() => {
    const first =
      panel.current?.querySelector<HTMLElement>("input:checked") ??
      panel.current?.querySelector<HTMLElement>("input");

    first?.focus({ preventScroll: true });
  });

  useEffect(() => {
    focusFirst();
  }, []);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      onDone();
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <section
      aria-labelledby={heading}
      className="factory-look"
      id={id}
      ref={panel}
    >
      <header className="factory-head">
        <h2 className="font-heading text-sm" id={heading}>
          Look
        </h2>
        <button
          className={`ml-auto ${SMALL_ACTION}`}
          onClick={onDone}
          type="button"
        >
          Done
        </button>
      </header>
      <fieldset className="factory-presets">
        <legend className="sr-only">Presets</legend>
        {PRESETS.map(({ id: own, look, name, says }) => (
          <label className="factory-preset relative" key={own}>
            <input
              checked={own === preset}
              className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
              name={heading}
              onChange={() => {
                factoryLook.choose(look);
              }}
              type="radio"
              value={own}
            />
            <Picture id={own} />
            <span className="font-heading text-sm">{name}</span>
            <span className="text-muted text-xs">{says}</span>
          </label>
        ))}
      </fieldset>
    </section>
  );
};
