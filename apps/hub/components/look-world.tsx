import { useMemo, useRef, useState } from "react";

import { hub } from "@/components/factory-hub";
import { useHands } from "@/components/look-hands";
import {
  Choices,
  Drawing,
  Part,
  Radios,
  Segments,
} from "@/components/look-parts";
import { useLook } from "@/components/use-look";
import { useMedia } from "@/components/use-media";
import type { Piece } from "@/lib/factory";
import {
  choicesOf,
  countSign,
  cutSign,
  factoryLook,
  LONGEST_SIGN,
  withChoices,
} from "@/lib/factory-look";
import type { FactoryLook } from "@/lib/factory-look";
import type { Machine } from "@/lib/machines";
import { AGENTS } from "@/lib/recipe";
import { pickedOf } from "@/world/choices";
import type { Option, WorldChoices } from "@/world/choices";
import { coloursFor } from "@/world/colours";
import type { Target } from "@/world/engine/sight";

const SIGN: Target = { id: "sign", kind: "place" };
const PET: Target = { id: "pet", kind: "place" };

const nameIn = (options: readonly Option[], id: string) =>
  options.find((option) => option.id === id)?.name;

interface OfWorld {
  /** The look that is kept, whatever a mouse is on now. */
  kept: FactoryLook;
  of: WorldChoices;
}

const signed = (look: FactoryLook, text: string) =>
  withChoices(look, { sign: text.trim() === "" ? null : text });

/**
 * The person's own words on the sign. A letter that takes several keys, as in Japanese or on the
 * keyboard of a phone, is left alone until it is done.
 */
export const SignPart = ({ kept, of }: OfWorld) => {
  const [draft, setDraft] = useState<string | null>(null);
  const { leave, rest, show } = useHands();
  const after = useRef<HTMLParagraphElement>(null);
  const text = draft ?? choicesOf(kept).sign ?? "";

  const write = (typed: string, isDone: boolean) => {
    const cut = cutSign(typed);

    setDraft(isDone ? cut : typed);
    factoryLook.choose(signed(factoryLook.kept(), cut), "sign");
    show(SIGN);
  };

  return (
    <Part says={`${countSign(text)} of ${LONGEST_SIGN}`} title="Sign">
      <input
        aria-label="The words on the sign"
        autoComplete="off"
        className="look-sign edge rounded-panel text-sm"
        enterKeyHint="done"
        onBlur={() => {
          setDraft(null);
          rest(null);
          factoryLook.choose(signed(factoryLook.kept(), text.trim()), "sign");
        }}
        onChange={({ currentTarget, nativeEvent }) => {
          write(
            currentTarget.value,
            !(nativeEvent instanceof InputEvent && nativeEvent.isComposing)
          );
        }}
        onCompositionEnd={({ currentTarget }) => {
          write(currentTarget.value, true);
        }}
        onFocus={() => {
          rest(SIGN);
          show(SIGN);
        }}
        onKeyDown={({ key, nativeEvent }) => {
          if (key === "Enter" && !nativeEvent.isComposing) {
            rest(null);
            leave();
            after.current?.focus({ preventScroll: true });
          }
        }}
        placeholder={of.sign}
        spellCheck={false}
        type="text"
        value={text}
      />
      <p className="sr-only" ref={after} tabIndex={-1}>
        {`The sign says ${text.trim() === "" ? of.sign : text}.`}
      </p>
    </Part>
  );
};

const useSubject = <Each extends Option>(
  options: readonly Each[],
  asked: Target | null,
  isAt: (option: Each, target: Target) => boolean
) => {
  const [first = null] = options;
  const [subject, setSubject] = useState<Option | null>(first);
  const [last, setLast] = useState(asked);
  const [pressed, setPressed] = useState<Target | null>(null);

  if (subject === null && first !== null) {
    setSubject(first);
  }

  if (asked !== last) {
    const wanted =
      asked === null ? null : options.find((option) => isAt(option, asked));

    setLast(asked);

    if (wanted) {
      setSubject(wanted);
      setPressed(asked);
    }
  }

  const here = options.find(({ id }) => id === subject?.id) ?? null;

  return {
    here,
    pressed,
    gone: here === null ? (subject?.name ?? null) : null,
    pick: (option: Each) => {
      setSubject(option);
      setPressed(null);
    },
  };
};

interface Kind extends Option {
  readonly key: string | null;
}

const NOBODY = "";

const KNOWN: readonly Kind[] = AGENTS.map(({ id, name }) => ({
  id,
  name,
  key: null,
}));

const isAwake = (piece: Piece) =>
  piece.kind === "agent" && piece.agent.status === "working";

const kindsIn = (pieces: readonly Piece[]) => {
  const kinds = new Map<string, Kind>();

  for (const piece of pieces.toSorted(
    (one, other) => Number(isAwake(other)) - Number(isAwake(one))
  )) {
    if (piece.kind === "agent") {
      const id = piece.agent.app ?? NOBODY;
      const name = id === NOBODY ? "Any other agent" : piece.agent.name;
      const key = piece.at === "agent" ? piece.key : null;

      kinds.set(id, { id, name, key: kinds.get(id)?.key ?? key });
    }
  }

  const others = [...kinds.values()].filter(({ id }) =>
    KNOWN.every((each) => each.id !== id)
  );

  return kinds.size === 0
    ? KNOWN
    : [...KNOWN.flatMap(({ id }) => kinds.get(id) ?? []), ...others];
};

const folkAt = (key: string | null) =>
  key === null ? null : ({ key, kind: "folk" } satisfies Target);

const castWith = (
  look: FactoryLook,
  { app, character, own }: { app: string; character: string; own: string }
) => {
  const others = Object.entries(choicesOf(look).cast).filter(
    ([each]) => each !== app
  );

  return withChoices(look, {
    cast: Object.fromEntries(
      character === own ? others : [...others, [app, character]]
    ),
  });
};

interface CastPartProps extends OfWorld {
  /** What a person pressed in the world last. */
  asked: Target | null;
  pieces: readonly Piece[];
}

/** Which character each kind of agent is. */
export const CastPart = ({ asked, kept, of, pieces }: CastPartProps) => {
  const { Logo } = hub();
  const look = useLook();
  const kinds = useMemo(() => kindsIn(pieces), [pieces]);

  const isOf = ({ id }: Kind, target: Target) =>
    target.kind === "folk" &&
    pieces.some(
      (piece) =>
        piece.kind === "agent" &&
        piece.key === target.key &&
        (piece.agent.app ?? NOBODY) === id
    );

  const { gone, here: kind, pick, pressed } = useSubject(kinds, asked, isOf);
  const { castOf, characters } = of;

  const characterIn = (drawn: FactoryLook, id: string) =>
    pickedOf(characters, choicesOf(drawn).cast[id], castOf(id));

  return (
    <Part
      gone={gone}
      of="cast"
      says={
        kind === null
          ? undefined
          : `${kind.name}: ${nameIn(characters, characterIn(look, kind.id))}`
      }
      title="Who is who"
    >
      <Radios
        className="look-subjects"
        label="Kind of agent"
        onPick={pick}
        options={kinds}
        picked={kind?.id ?? null}
        targetOf={({ key }) => folkAt(key)}
      >
        {({ id, name }) => (
          <>
            <Drawing
              at={characters.findIndex(
                (character) => character.id === characterIn(look, id)
              )}
              count={characters.length}
              sheet={`${kept.world}-cast`}
            />
            {id === NOBODY ? null : <Logo fit id={id} name={name} size={14} />}
            <span className="truncate text-xs">{name}</span>
          </>
        )}
      </Radios>
      {kind === null ? null : (
        <Choices
          className="look-drawings"
          label={`${kind.name} is`}
          lookWith={(drawn, { id }) =>
            castWith(drawn, {
              app: kind.id,
              character: id,
              own: castOf(kind.id),
            })
          }
          options={characters}
          picked={characterIn(kept, kind.id)}
          step={`cast ${kind.id}`}
          target={
            pressed !== null && isOf(kind, pressed) ? pressed : folkAt(kind.key)
          }
        >
          {({ id }) => (
            <Drawing
              at={characters.findIndex((character) => character.id === id)}
              count={characters.length}
              sheet={`${kept.world}-cast`}
            />
          )}
        </Choices>
      )}
    </Part>
  );
};

interface MachinesPartProps extends OfWorld {
  /** What a person pressed in the world last. */
  asked: Target | null;
  machines: readonly Machine[];
}

const placeOf = (name: string) =>
  ({ id: `machine:${name}`, kind: "place" }) satisfies Target;

/** The colour of each machine. */
export const MachinesPart = ({
  asked,
  kept,
  machines,
  of: { colours, machine },
}: MachinesPartProps) => {
  const look = useLook();

  const options = useMemo(
    () => machines.map((each) => ({ id: each.name, name: each.name })),
    [machines]
  );

  const {
    gone,
    here: picked,
    pick,
  } = useSubject(
    options,
    asked,
    ({ id }, target) => target.kind === "place" && target.id === placeOf(id).id
  );

  const [first, ...rest] = colours;

  if ((picked === null && gone === null) || first === undefined) {
    return null;
  }

  const coloursIn = (drawn: FactoryLook) =>
    coloursFor(
      options.map(({ id }) => id),
      [first.id, ...rest.map(({ id }) => id)],
      choicesOf(drawn).paint
    );

  const shown = coloursIn(look);

  const cssOf = (id: string) =>
    colours.find((colour) => colour.id === shown.get(id))?.css;

  return (
    <Part
      gone={gone}
      of="machines"
      says={
        picked === null
          ? undefined
          : `${picked.name}: ${nameIn(colours, shown.get(picked.id) ?? "")}`
      }
      title="Machines"
    >
      <Radios
        className="look-subjects look-machines"
        label="Machine"
        onPick={pick}
        options={options}
        picked={picked?.id ?? null}
        targetOf={({ id }) => placeOf(id)}
      >
        {(option) => (
          <>
            <span
              aria-hidden="true"
              className="look-colour"
              data-machine={machine}
              style={{ color: cssOf(option.id) }}
            />
            <span className="truncate text-xs">{option.name}</span>
          </>
        )}
      </Radios>
      {picked === null ? null : (
        <Choices
          className="look-colours"
          label={`${picked.name} is`}
          lookWith={(drawn, { id }) =>
            withChoices(drawn, {
              paint: { ...choicesOf(drawn).paint, [picked.id]: id },
            })
          }
          options={colours}
          picked={coloursIn(kept).get(picked.id) ?? null}
          step={`paint ${picked.id}`}
          target={placeOf(picked.id)}
        >
          {({ css }) => (
            <span
              aria-hidden="true"
              className="look-colour"
              data-machine={machine}
              style={{ color: css }}
            />
          )}
        </Choices>
      )}
    </Part>
  );
};

/** Who else is there. */
export const PetPart = ({ kept, of: { pets } }: OfWorld) => {
  const look = useLook();
  const own = pets[0]?.id ?? "";

  const petIn = (drawn: FactoryLook) =>
    pickedOf(pets, choicesOf(drawn).pet, own);

  return (
    <Part says={nameIn(pets, petIn(look))} title="Pet">
      <Choices
        className="look-drawings"
        label="Pet"
        lookWith={(drawn, { id }) =>
          withChoices(drawn, { pet: id === own ? null : id })
        }
        options={pets}
        picked={petIn(kept)}
        step="pet"
        target={PET}
      >
        {({ id }) => (
          <Drawing
            at={pets.findIndex((pet) => pet.id === id)}
            count={pets.length - 1}
            sheet={`${kept.world}-pets`}
          />
        )}
      </Choices>
    </Part>
  );
};

const PACES = [
  { id: "lively", name: "Lively" },
  { id: "calm", name: "Calm" },
] as const;

/** How much the world moves by itself. */
export const PacePart = ({ kept }: Pick<OfWorld, "kept">) => {
  const isStill = useMedia("(prefers-reduced-motion: reduce)");

  return (
    <Part title="Pace">
      <Segments
        label="Pace"
        lookWith={(look, { id }) => ({ ...look, pace: id })}
        options={PACES}
        picked={kept.pace}
        step="pace"
      />
      {isStill ? (
        <p className="text-muted text-xs">
          This device asks for less motion, so nothing moves by itself.
        </p>
      ) : null}
    </Part>
  );
};
