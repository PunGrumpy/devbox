"use client";

import { useAsyncOptions } from "@ui-sdk/react/async-options";
import {
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { useMemo, useState } from "react";

import { DotDialog } from "@/components/dotfiles-dialog";
import { FIELD } from "@/components/form";
import {
  BusyLabel,
  Choice,
  PANEL,
  POPUP,
  POPUP_ITEM,
  PRIMARY,
  SMALL_ACTION,
} from "@/components/frame";
import { CheckIcon, ChevronIcon } from "@/components/icons";
import { ToolSearch } from "@/components/list";
import { Refusal, SeverityMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { useEdit } from "@/components/setup-acts";
import { ThingMark, ThingName } from "@/components/setup-things";
import { TickThing } from "@/components/setup-tick";
import { useOneStop } from "@/components/use-one-stop";
import type { AccountDriver } from "@/lib/copy-ask";
import { countWords } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import {
  accountThing,
  accountWhyNot,
  bringsSkill,
  DRIVER_NAME,
  flipped,
  offeredOf,
  reposOf,
  searched,
  skillThing,
} from "@/lib/setups-add";
import { handOut } from "@/lib/setups-giving";
import { manyNamed } from "@/lib/setups-lines";
import { adding, tell, withThings } from "@/lib/setups-takers";
import type { Told } from "@/lib/setups-takers";
import {
  namesIt,
  SHOWN_KINDS,
  thingKey,
  thingsIn,
  viewOf,
} from "@/lib/setups-view";
import { thingWords } from "@/lib/setups-words";
import {
  installsWords,
  NOT_ANSWERING,
  noMatchWords,
  SEARCH_CHARS,
  SEARCH_PAUSE_MS,
  SearchFailedError,
  SEARCHING,
  searchSkills,
  typedRef,
} from "@/lib/skill-search";
import { skillRefOf } from "@/lib/skills";
import { markSignedOut } from "@/lib/store";
import { useMenuOpen } from "@/lib/use-menu-open";

import type {
  Setup,
  Thing,
  ThingKind,
} from "../../../packages/machine/src/setup";

const TAB = {
  account: "Accounts",
  agent: "Agents",
  app: "Apps",
  skill: "Skills",
  tool: "Tools",
} satisfies Record<ThingKind, string>;

const KIND_TABS = SHOWN_KINDS.map((key) => ({ key, label: TAB[key] }));

interface Offered {
  readonly note: string | null;
  readonly thing: Thing;
}

const asOffered = (thing: Thing) => ({ note: null, thing }) satisfies Offered;

const useSkillSearch = (query: string) => {
  const search = useAsyncOptions(
    async (text, { signal }) => {
      try {
        return await searchSkills(text, signal);
      } catch (error) {
        if (error instanceof SearchFailedError && error.signedOut) {
          markSignedOut();
        }

        throw error;
      }
    },
    { debounce: SEARCH_PAUSE_MS, minLength: SEARCH_CHARS.min }
  );

  const isAsked = query.trim().length >= SEARCH_CHARS.min;
  const isCurrent = search.query.trim() === query.trim();
  const isIn = isAsked && isCurrent && search.status === "idle";
  const typed = typedRef(query);

  const note = () => {
    if (!isAsked) {
      return null;
    }

    if (search.status === "error") {
      return NOT_ANSWERING;
    }

    return isIn ? null : SEARCHING;
  };

  return {
    found: [
      ...(typed === null ? [] : [asOffered(skillThing(typed))]),
      ...(isIn ? search.items : []).flatMap(({ installs, ref }) =>
        ref === typed
          ? []
          : [{ note: installsWords(installs), thing: skillThing(ref) }]
      ),
    ] satisfies readonly Offered[],
    note: note(),
    setQuery: search.setQuery,
  };
};

interface RowsProps {
  onFlip: (thing: Thing) => void;
  picked: readonly Thing[];
  rows: readonly Offered[];
  setup: Setup;
}

const Rows = ({ onFlip, picked, rows, setup }: RowsProps) => {
  const inIt = thingsIn(setup);

  const isInIt = (thing: Thing) => {
    const ref = thing.kind === "skill" ? skillRefOf(thing.id) : null;

    return ref === null ? namesIt(inIt, thing) : bringsSkill(inIt, ref);
  };

  const free = rows.filter(({ thing }) => !isInIt(thing));

  const { onKeyDownCapture, stopAt } = useOneStop(
    free.map(({ thing }) => thingKey(thing))
  );

  return (
    <ul className="divide-line divide-y" onKeyDownCapture={onKeyDownCapture}>
      {rows.map(({ note, thing }) => (
        <li className="flex min-w-0" key={thingKey(thing)}>
          {isInIt(thing) ? (
            <span className="text-muted flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 py-1">
              <CheckIcon className="size-4 shrink-0" />
              <ThingMark thing={thing} />
              <span className="min-w-0 flex-1">
                <ThingName thing={thing} />
              </span>
              <span className="shrink-0 text-xs">in it already</span>
            </span>
          ) : (
            <TickThing
              isOn={namesIt(picked, thing)}
              note={note}
              onToggle={() => {
                onFlip(thing);
              }}
              stop={stopAt(thingKey(thing))}
              thing={thing}
            />
          )}
        </li>
      ))}
    </ul>
  );
};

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
        <button className={SMALL_ACTION} type="submit">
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
      <MenuTrigger className="text-muted hover:text-fg data-open:text-fg inline-flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-full px-3 text-sm transition-[color] duration-(--speed-quick)">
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

const Say = ({ picked, told }: { picked: readonly Thing[]; told: Told }) => {
  const repos = reposOf(picked);

  if (picked.length === 0) {
    return <p className="text-muted">Pick what each machine should have.</p>;
  }

  return (
    <>
      <p className="flex items-start gap-2">
        {told.ends === null && told.stuck === null ? null : (
          <SeverityMark severity="warning" />
        )}
        <span className="min-w-0 wrap-anywhere">{told.words}</span>
      </p>
      {repos.length === 0 ? null : (
        <p className="text-muted wrap-anywhere">
          Your agents do what a skill says.{" "}
          {`${picked.length === 1 ? "This one is" : "These are"} from ${manyNamed(repos, 6)}.`}
        </p>
      )}
    </>
  );
};

const addWords = ({ later, now }: Told, first: string | null) => {
  if (first !== null) {
    return `Add to ${first}`;
  }

  const names = [...now, ...later].map(({ machine }) => machine);
  const [only] = names;

  if (only === undefined) {
    return "Add";
  }

  return names.length === 1
    ? `Add to ${only}`
    : `Add to ${countWords(names.length, "machine")}`;
};

interface SetupAddProps {
  /** The kind it opens on. */
  kind: ThingKind;
  machines: readonly Machine[];
  onClose: () => void;
  setup: Setup;
}

const FIND = {
  account: "Find an account",
  agent: "Find an agent",
  app: "Find an app",
  skill: "Find a skill, or name owner/repo",
  tool: "Find a tool",
} satisfies Record<ThingKind, string>;

const noneWords = (kind: ThingKind, query: string, setup: Setup) => {
  if (kind === "skill") {
    return query.trim().length < SEARCH_CHARS.min
      ? "Type to find one on skills.sh, or name one as owner/repo@skill."
      : noMatchWords(query);
  }

  if (query.trim() !== "") {
    return `Nothing here holds “${query.trim()}”.`;
  }

  return kind === "account"
    ? "No machine has one that is not in this setup."
    : `${setup.name} has every one there is.`;
};

const useOffered = (
  kind: ThingKind,
  { machines, setup }: Pick<SetupAddProps, "machines" | "setup">,
  made: readonly Thing[]
) => {
  const [query, setQuery] = useState("");
  const skills = useSkillSearch(kind === "skill" ? query : "");
  const view = useMemo(() => viewOf(setup, machines), [machines, setup]);

  const here = searched(
    [
      ...made.filter((thing) => thing.kind === kind),
      ...offeredOf(setup, view, kind).filter((thing) => !namesIt(made, thing)),
    ],
    query
  );

  const found =
    kind === "skill"
      ? skills.found.filter(({ thing }) => !namesIt(here, thing))
      : [];

  return {
    query,
    note: kind === "skill" ? skills.note : null,
    rows: [...here.map(asOffered), ...found],
    setQuery: (next: string) => {
      setQuery(next);
      skills.setQuery(kind === "skill" ? next : "");
    },
  };
};

/** Adds things to a setup, on every machine at once or on one first. */
export const SetupAdd = ({
  kind: opensOn,
  machines,
  onClose,
  setup,
}: SetupAddProps) => {
  const [kind, setKind] = useState(opensOn);
  const [picked, setPicked] = useState<readonly Thing[]>([]);
  const [made, setMade] = useState<readonly Thing[]>([]);
  const [first, setFirst] = useState<string | null>(null);
  const { isSending, send, why } = useEdit(setup.id);

  const { note, query, rows, setQuery } = useOffered(
    kind,
    { machines, setup },
    made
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
      handOut(told, next);
      onClose();
    }
  };

  const list = () =>
    rows.length === 0 ? (
      <p className="text-muted px-3 py-3">
        {note ?? noneWords(kind, query, setup)}
      </p>
    ) : (
      <>
        <Rows
          onFlip={(thing) => {
            setPicked(flipped(picked, thing));
          }}
          picked={picked}
          rows={rows}
          setup={setup}
        />
        {note === null ? null : <p className="text-muted px-3 py-3">{note}</p>}
      </>
    );

  return (
    <DotDialog
      foot={
        <>
          {first !== null ||
          (setup.machines.length > 1 && choices.length > 0) ? (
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
      }
      isHeld={isSending}
      onClose={onClose}
      staysBeside={picked.length > 0}
      title={`Add to ${setup.name}`}
    >
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4 pt-2 text-sm">
        <div className="-mx-4 shrink-0 [scrollbar-width:none] overflow-x-auto px-4">
          <Choice
            className="w-max text-sm"
            label="What to add"
            onChoose={(next) => {
              setKind(next);
              setQuery("");
            }}
            options={KIND_TABS}
            value={kind}
          />
        </div>
        <div className="flex shrink-0 [&>*]:max-w-none">
          <ToolSearch label={FIND[kind]} onChange={setQuery} value={query} />
        </div>
        <div
          className={`${PANEL} h-66 min-h-33 overflow-y-auto overscroll-contain`}
        >
          {list()}
        </div>
        {kind === "account" ? (
          <NewAccount
            machines={machines}
            onMake={(thing) => {
              setMade([...made, thing]);
              setPicked([...picked, thing]);
              setQuery("");
            }}
            picked={picked}
            setup={setup}
          />
        ) : null}
        <div
          aria-live="polite"
          className="flex min-h-16 shrink-0 flex-col gap-1 leading-normal"
        >
          <Say picked={picked} told={told} />
          {why === null ? null : <Refusal>{why}</Refusal>}
        </div>
      </div>
    </DotDialog>
  );
};
