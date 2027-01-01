"use client";

import {
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { useMemo, useState } from "react";

import { AddThings } from "@/components/add-things";
import type { AddPlace } from "@/components/add-things";
import { FIELD } from "@/components/form";
import {
  ACTION,
  BusyLabel,
  Choice,
  POPUP,
  POPUP_ITEM,
  PRIMARY,
  SMALL_ACTION,
} from "@/components/frame";
import { CheckIcon, ChevronIcon } from "@/components/icons";
import { Refusal, SeverityMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { useEdit } from "@/components/setup-acts";
import { holdsOf } from "@/lib/add-fleet";
import { stillPicked } from "@/lib/add-picks";
import type { AccountDriver } from "@/lib/copy-ask";
import { countWords } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import {
  accountThing,
  accountWhyNot,
  DRIVER_NAME,
  foundIn,
} from "@/lib/setups-add";
import { handOut } from "@/lib/setups-giving";
import { adding, tell, withThings } from "@/lib/setups-takers";
import type { Told } from "@/lib/setups-takers";
import { thingsIn, viewOf } from "@/lib/setups-view";
import { thingWords } from "@/lib/setups-words";
import { useMenuOpen } from "@/lib/use-menu-open";

import type {
  Setup,
  Thing,
  ThingKind,
} from "../../../packages/machine/src/setup";

const DRIVERS = [
  { key: "claudeAgent", label: DRIVER_NAME.claudeAgent },
  { key: "codex", label: DRIVER_NAME.codex },
] as const satisfies readonly { key: AccountDriver; label: string }[];

interface NewAccountProps {
  machines: readonly Machine[];
  onMake: (thing: Thing) => void;
  picked: readonly Thing[];
  setup: Setup;
}

const NewAccount = ({ machines, onMake, picked, setup }: NewAccountProps) => {
  const [driver, setDriver] = useState<AccountDriver>("claudeAgent");
  const [name, setName] = useState("");
  const [isTried, setIsTried] = useState(false);
  const why = accountWhyNot(setup, picked, { driver, name });

  return (
    <form
      className="flex shrink-0 flex-col gap-2"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setIsTried(true);

        if (why === null) {
          onMake(accountThing(setup, picked, machines, { driver, name }));
          setName("");
          setIsTried(false);
        }
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-heading text-sm">A new account</h3>
        <Choice
          className="text-xs"
          label="Whose account it is"
          onChoose={setDriver}
          options={DRIVERS}
          value={driver}
        />
      </div>
      <div className="flex items-center gap-2">
        <input
          aria-describedby="new-account-why"
          aria-invalid={isTried && why !== null}
          aria-label="Name of the new account"
          autoComplete="off"
          className={`${FIELD} min-w-0 flex-1`}
          onChange={(event) => {
            setName(event.target.value);
            setIsTried(false);
          }}
          placeholder="Work"
          spellCheck={false}
          type="text"
          value={name}
        />
        <button className={ACTION} type="submit">
          Pick it
        </button>
      </div>
      <p
        className="text-muted min-h-4 text-xs"
        id="new-account-why"
        role="alert"
      >
        {isTried ? why : null}
      </p>
    </form>
  );
};

interface FirstProps {
  first: string | null;
  names: readonly string[];
  onChoose: (first: string | null) => void;
}

const EVERY = "";

/** Which machine of a setup gets a new thing first, or all of them at once. */
export const FirstMenu = ({ first, names, onChoose }: FirstProps) => {
  const menu = useMenuOpen();

  return (
    <Menu {...menu}>
      <MenuTrigger className="text-muted hover:text-fg data-open:text-fg inline-flex h-(--control) min-w-0 cursor-pointer items-center gap-2 rounded-full px-3 text-sm transition-[color] duration-(--speed-quick)">
        <span className="sr-only">Which machine gets it first: </span>
        <Clipped>{first === null ? "All at once" : `${first} first`}</Clipped>
        <ChevronIcon className="size-3 shrink-0 rotate-180" />
      </MenuTrigger>
      <MenuContent
        align="end"
        className={`${POPUP} max-w-80 outline-none`}
        sideOffset={4}
      >
        <MenuRadioGroup
          onValueChange={(next) => {
            onChoose(next === EVERY ? null : next);
          }}
          value={first ?? EVERY}
        >
          {[EVERY, ...names].map((name) => (
            <MenuRadioItem
              className={`${POPUP_ITEM} text-muted data-checked:text-fg grid-cols-[minmax(0,1fr)_0.875rem]`}
              closeOnSelect
              key={name}
              value={name}
            >
              <Clipped>
                {name === EVERY ? "All at once" : `${name} first`}
              </Clipped>
              <MenuItemIndicator className="flex">
                <CheckIcon className="size-3.5" />
              </MenuItemIndicator>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
};

const Say = ({ picked, told }: { picked: readonly Thing[]; told: Told }) =>
  picked.length === 0 ? (
    <p className="text-muted">Pick what each machine should have.</p>
  ) : (
    <p className="flex items-start gap-2 text-sm">
      {told.ends === null && told.stuck === null ? null : (
        <SeverityMark severity="warning" />
      )}
      <span className="min-w-0 wrap-anywhere">{told.words}</span>
    </p>
  );

const addWords = ({ later, now, waits }: Told, first: string | null) => {
  if (first !== null) {
    return `Add to ${first}`;
  }

  const names = [...now, ...waits, ...later].map(({ machine }) => machine);
  const [only] = names;

  if (only === undefined) {
    return "Add";
  }

  return names.length === 1
    ? `Add to ${only}`
    : `Add to ${countWords(names.length, "machine")}`;
};

const KINDS = [
  "agent",
  "app",
  "tool",
  "skill",
  "account",
] as const satisfies readonly ThingKind[];

const PARTS: ReadonlySet<ThingKind> = new Set(["agent", "app", "tool"]);

export interface SetupAddProps {
  /** The kind it opens on, which stands first. */
  kind: ThingKind;
  machines: readonly Machine[];
  onClose: () => void;
  setup: Setup;
}

/** Adds things to a setup, on every machine at once or on one first. */
export const SetupAdd = ({ kind, machines, onClose, setup }: SetupAddProps) => {
  const [chosen, setChosen] = useState<readonly Thing[]>([]);
  const [isMaking, setIsMaking] = useState(kind === "account");
  const [first, setFirst] = useState<string | null>(null);
  const { isSending, send, why } = useEdit(setup.id);

  const more = useMemo(
    () => foundIn(viewOf(setup, machines)),
    [machines, setup]
  );

  const place = useMemo(() => {
    const things = thingsIn(setup);

    return {
      things,
      kinds: [kind, ...KINDS.filter((each) => each !== kind)],
      machine: null,
      name: setup.name,
      others: { behind: null, chosen: things },
    } satisfies AddPlace;
  }, [kind, setup]);

  const picked = useMemo(
    () => stillPicked(chosen, holdsOf(place.things)),
    [chosen, place]
  );

  const { choices, told } = useMemo(() => {
    const next = withThings(setup, picked);
    const all = tell(next, machines, { things: picked });
    const ready = all.now.map(({ machine }) => machine);

    return {
      choices:
        first === null || ready.includes(first) ? ready : [first, ...ready],
      told:
        first === null ? all : tell(next, machines, { first, things: picked }),
    };
  }, [first, machines, picked, setup]);

  const canAdd = picked.length > 0 && told.stuck === null;

  const add = async () => {
    const said = `Added ${thingWords(picked)}`;

    const next = await send(
      adding(setup, picked),
      first === null ? said : `${said}, on ${first} first`
    );

    if (next !== null) {
      void handOut(told, next);
      onClose();
    }
  };

  const foot = () => (
    <>
      {first !== null || (setup.machines.length > 1 && choices.length > 0) ? (
        <FirstMenu first={first} names={choices} onChoose={setFirst} />
      ) : null}
      <button
        aria-busy={isSending}
        aria-disabled={isSending || !canAdd}
        className={PRIMARY}
        onClick={() => {
          if (!isSending && canAdd) {
            void add();
          }
        }}
        type="button"
      >
        <BusyLabel
          busy={isSending}
          idle={addWords(told, first)}
          working="Adding…"
        />
      </button>
    </>
  );

  return (
    <AddThings
      foot={foot}
      isHeld={isSending}
      isWhole={PARTS.has(kind)}
      label="On your machines"
      machines={machines}
      make={
        isMaking ? (
          <NewAccount
            machines={machines}
            onMake={(thing) => {
              setChosen([...picked, thing]);
            }}
            picked={picked}
            setup={setup}
          />
        ) : (
          <button
            className={`${SMALL_ACTION} self-start`}
            onClick={() => {
              setIsMaking(true);
            }}
            type="button"
          >
            Make a new account
          </button>
        )
      }
      more={more}
      onClose={onClose}
      onPick={setChosen}
      picked={picked}
      place={place}
      title={`Add to ${setup.name}`}
    >
      <div aria-live="polite">
        <Say picked={picked} told={told} />
      </div>
      {why === null ? null : <Refusal>{why}</Refusal>}
    </AddThings>
  );
};
