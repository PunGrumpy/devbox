import { useEffect, useId, useRef } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { hub } from "@/components/factory-hub";
import { useHands, usePart } from "@/components/look-hands";
import { factoryLook } from "@/lib/factory-look";
import type { FactoryLook } from "@/lib/factory-look";
import type { Option } from "@/world/choices";
import type { Target } from "@/world/engine/sight";

const MOMENT_MS = 100;

interface PartProps extends PropsWithChildren {
  /** Who it is about, while they are not there. */
  gone?: string | null;
  /** What of a world it changes, for what a person presses there to find it. */
  of?: "cast" | "machines";
  /** What it is set to, in a word. */
  says?: string;
  title: string;
}

/** One thing a person can change. The camera goes back once they are done with it. */
export const Part = ({ children, gone = null, of, says, title }: PartProps) => {
  const heading = useId();
  const news = useId();
  const part = usePart();
  const { Clipped } = hub();

  return (
    <section
      {...part}
      aria-describedby={gone === null ? undefined : news}
      aria-labelledby={heading}
      className="look-part"
      data-of={of}
    >
      <header className="look-title">
        <h3 className="font-heading text-xs" id={heading}>
          {title}
        </h3>
        {says === undefined ? null : (
          <span aria-hidden="true" className="text-muted min-w-0 text-xs">
            <Clipped>{says}</Clipped>
          </span>
        )}
      </header>
      {children}
      {gone === null ? null : (
        <p className="text-muted text-xs" id={news}>
          {`${gone} is not here now. Pick another.`}
        </p>
      )}
    </section>
  );
};

interface RadiosProps<Each extends Option> {
  children: (option: Each) => ReactNode;
  className: string;
  label: string;
  /** What an option is called where a person does not see it, if more than its name shows. */
  nameOf?: (option: Each) => string;
  onPick: (option: Each) => void;
  /** A mouse has been on the option for a moment. */
  onTry?: (option: Each) => void;
  options: readonly Each[];
  picked: string | null;
  /** Where in the world an option is to be seen. */
  targetOf: (option: Each) => Target | null;
}

/**
 * Options of which one is on, each drawn by `children`. It is on as soon as it is picked, with the
 * arrow keys as well, and the camera goes to where it shows.
 */
export const Radios = <Each extends Option>({
  children,
  className,
  label,
  nameOf,
  onPick,
  onTry,
  options,
  picked,
  targetOf,
}: RadiosProps<Each>) => {
  const group = useId();
  const { show } = useHands();
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(soon.current);
      factoryLook.preview(null);
    },
    []
  );

  return (
    <div
      aria-label={label}
      className={className}
      onPointerLeave={() => {
        clearTimeout(soon.current);
        factoryLook.preview(null);
      }}
      role="radiogroup"
    >
      {options.map((option) => (
        <label
          className="look-option"
          key={option.id}
          onPointerEnter={({ pointerType }) => {
            clearTimeout(soon.current);

            if (pointerType === "mouse") {
              soon.current = setTimeout(() => {
                onTry?.(option);
                show(targetOf(option));
              }, MOMENT_MS);
            }
          }}
        >
          <input
            aria-label={nameOf?.(option) ?? option.name}
            checked={option.id === picked}
            name={group}
            onChange={() => {
              clearTimeout(soon.current);
              onPick(option);
              show(targetOf(option));
            }}
            onFocus={() => {
              show(targetOf(option));
            }}
            type="radio"
            value={option.id}
          />
          {children(option)}
        </label>
      ))}
    </div>
  );
};

interface ChoicesProps<Each extends Option> extends Omit<
  RadiosProps<Each>,
  "onPick" | "onTry" | "targetOf"
> {
  /** `look` with an option on. */
  lookWith: (look: FactoryLook, option: Each) => FactoryLook;
  /** What is changed, so that a run of the arrow keys through it is one change to Undo. */
  step: string;
  target: Target | null;
}

const isSameWorld = (one: FactoryLook, other: FactoryLook) =>
  one.world === other.world;

/**
 * Options that change the look. The world has one on while a mouse is on it, unless that takes another
 * world, and keeps it once it is picked.
 */
export const Choices = <Each extends Option>({
  lookWith,
  picked,
  step,
  target,
  ...props
}: ChoicesProps<Each>) => {
  const { pick } = useHands();

  return (
    <Radios
      {...props}
      onPick={(option) => {
        pick(lookWith(factoryLook.kept(), option), step);
      }}
      onTry={(option) => {
        const kept = factoryLook.kept();
        const look = lookWith(kept, option);
        const isNews = option.id !== picked && isSameWorld(kept, look);

        factoryLook.preview(isNews ? look : null);
      }}
      picked={picked}
      targetOf={() => target}
    />
  );
};

type SegmentsProps<Each extends Option> = Omit<
  ChoicesProps<Each>,
  "children" | "className" | "target"
>;

/** A few words of which one is on. */
export const Segments = <Each extends Option>(props: SegmentsProps<Each>) => (
  <Choices {...props} className="look-segments text-xs" target={null}>
    {({ name }) => <span>{name}</span>}
  </Choices>
);

interface DrawingProps {
  /** Which one of the row it is. One past the last is nobody. */
  at: number;
  count: number;
  /** The picture with a row of drawings in it, in the order of the options they are of. */
  sheet: string;
}

/** Somebody of a world, as a small drawing. */
export const Drawing = ({ at, count, sheet }: DrawingProps) =>
  at < count ? (
    <span
      aria-hidden="true"
      className="look-drawing"
      data-sheet={sheet}
      style={{
        backgroundPosition: `${(at / (count - 1)) * 100}% 0`,
        backgroundSize: `${count * 100}% 100%`,
      }}
    />
  ) : (
    <span aria-hidden="true" className="look-drawing look-nobody" />
  );
