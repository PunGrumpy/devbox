"use client";

import { use, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { useFocusNext } from "@/components/actions";
import { SystemMark } from "@/components/brand";
import { Command } from "@/components/command";
import { DocsLink } from "@/components/docs-link";
import { ActionRow, ARRIVE, Input, Step, Tick } from "@/components/form";
import {
  BusyLabel,
  Choice,
  EmptyCard,
  PRIMARY,
  UNDERLINED_LINK,
} from "@/components/frame";
import { TEXT_LINK, ToolSearch } from "@/components/list";
import { useTurnings } from "@/components/memory-acts";
import { PageLink } from "@/components/page-link";
import { Pick, PickList } from "@/components/pick-list";
import { Clipped } from "@/components/popover";
import { RoleNote } from "@/components/role";
import { SEGMENT } from "@/components/tab-parts";
import { TurningRows } from "@/components/turning-on";
import { AroundContext, phaseOf, useAddPhase } from "@/lib/around";
import {
  EMPTY_PLACE,
  endpointSent,
  makePassword,
  passwordProblem,
  PLACE_FIELDS,
  placeFor,
  placeProblems,
  PLACES,
} from "@/lib/backup-place";
import type { PlaceDraft } from "@/lib/backup-place";
import { listed } from "@/lib/count";
import { isTailscaleOnly } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import {
  BACKUP_SETUP_STEPS,
  lastRunAt,
  MEMORY_ACTS,
  setupStand,
} from "@/lib/memory-backups";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import { canSeal } from "@/lib/seal";
import { isTurning, turningOnStore } from "@/lib/turning-on";

type Field = Exclude<keyof PlaceDraft, "kind">;

// WARNING: the only deep link to R2 that Cloudflare documents, so the account, the bucket and the keys all lead here.
const R2_PAGE = "https://dash.cloudflare.com/?to=/:account/r2/overview";

const R2Link = ({ children }: { children: string }) => (
  <a
    className={UNDERLINED_LINK}
    href={R2_PAGE}
    rel="noreferrer"
    target="_blank"
  >
    {children}
  </a>
);

interface FieldWords {
  readonly hint: ReactNode;
  readonly label: string;
  readonly placeholder: string;
}

const KEYS = {
  keyId: {
    hint: "Keys that may read, write and delete in this bucket, and nowhere else.",
    label: "Access key ID",
    placeholder: "",
  },
  secret: {
    hint: "It was shown once, with the access key ID.",
    label: "Secret access key",
    placeholder: "",
  },
} satisfies Partial<Record<Field, FieldWords>>;

const FIELDS = {
  r2: {
    ...KEYS,
    account: {
      hint: (
        <p>
          It is on <R2Link>your R2 page at Cloudflare</R2Link>. The S3 endpoint
          shown there works too.
        </p>
      ),
      label: "Account ID",
      placeholder: "32 letters and digits",
    },
    bucket: {
      hint: (
        <p>
          <R2Link>Make a bucket</R2Link> for backups alone, and leave it
          private.
        </p>
      ),
      label: "Bucket",
      placeholder: "agent-backup",
    },
    keyId: {
      ...KEYS.keyId,
      hint: (
        <p>
          <R2Link>Make an API token</R2Link> under Manage, next to API Tokens:
          Object Read &amp; Write, for this bucket alone.
        </p>
      ),
    },
    secret: {
      ...KEYS.secret,
      hint: "Cloudflare shows it once, with the access key ID.",
    },
  },
  s3: {
    ...KEYS,
    bucket: {
      hint: "A bucket for backups alone, which is not public.",
      label: "Bucket",
      placeholder: "agent-backup",
    },
    endpoint: {
      hint: "Where the storage answers, without the bucket.",
      label: "Endpoint",
      placeholder: "https://s3.eu-central-1.amazonaws.com",
    },
    region: {
      hint: "As your storage names it. Where it names none, us-east-1 usually works.",
      label: "Region",
      placeholder: "eu-central-1",
    },
  },
} satisfies Record<PlaceDraft["kind"], Partial<Record<Field, FieldWords>>>;

interface PlaceFieldsProps {
  draft: PlaceDraft;
  idOf: (field: Field) => string;
  onDraft: (draft: PlaceDraft) => void;
  problems: ReadonlyMap<Field, string>;
  shown: boolean;
}

const PlaceFields = ({
  draft,
  idOf,
  onDraft,
  problems,
  shown,
}: PlaceFieldsProps) => {
  const words: Partial<Record<Field, FieldWords>> = FIELDS[draft.kind];

  return (
    <div className={`flex flex-col gap-4 ${ARRIVE}`} key={draft.kind}>
      {PLACE_FIELDS[draft.kind].map((field) => {
        const said = words[field];

        return (
          <Input
            hint={said?.hint}
            id={idOf(field)}
            key={field}
            label={said?.label ?? field}
            onChange={(typed) => {
              onDraft({ ...draft, [field]: typed });
            }}
            placeholder={said?.placeholder ?? ""}
            problem={problems.get(field)}
            secret={field === "secret"}
            sent={field === "endpoint" ? endpointSent(draft) : undefined}
            shown={shown}
            value={draft[field]}
          />
        );
      })}
    </div>
  );
};

const LEAST_SEARCHED = 8;

interface MachinesPickedProps {
  freshAtFirst: ReadonlySet<string>;
  machines: readonly Machine[];
  onPicked: (picked: ReadonlySet<string>) => void;
  picked: ReadonlySet<string>;
}

const toggled = (
  picked: ReadonlySet<string>,
  names: readonly string[],
  on: boolean
) => {
  const next = new Set(picked);

  for (const name of names) {
    if (on) {
      next.add(name);
    } else {
      next.delete(name);
    }
  }

  return next;
};

const freshIn = (machines: readonly Machine[]) =>
  machines.flatMap((machine) =>
    setupStand(machine).isNew ? [machine.name] : []
  );

const MachinesPicked = ({
  freshAtFirst,
  machines,
  onPicked,
  picked,
}: MachinesPickedProps) => {
  const [typed, setTyped] = useState("");
  const isSearched = machines.length >= LEAST_SEARCHED;
  const word = isSearched ? typed.trim().toLowerCase() : "";

  const found = machines.filter(({ name }) =>
    name.toLowerCase().includes(word)
  );

  const fresh = machines.flatMap((machine) =>
    setupStand(machine).isNew || freshAtFirst.has(machine.name)
      ? [machine.name]
      : []
  );

  const isAll = fresh.length > 0 && fresh.every((name) => picked.has(name));

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {isSearched ? (
        <div className="flex">
          <ToolSearch
            label="Find a machine"
            onChange={setTyped}
            value={typed}
          />
        </div>
      ) : null}
      <PickList>
        {fresh.length < 2 || word !== "" ? null : (
          <Pick
            on={isAll}
            onToggle={() => {
              onPicked(toggled(picked, fresh, !isAll));
            }}
          >
            <span>Every machine with no backup yet</span>
            <span className="text-muted text-xs tabular-nums">
              {fresh.length}
            </span>
          </Pick>
        )}
        {found.map((machine) => {
          const { can, note } = setupStand(machine);
          const { name } = machine;
          const on = can && picked.has(name);
          const isKnown = can && freshAtFirst.has(name);

          return (
            <Pick
              disabled={!can}
              key={name}
              on={on}
              onToggle={() => {
                onPicked(toggled(picked, [name], !on));
              }}
            >
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="flex self-center">
                  <SystemMark machine={machine} />
                </span>
                <Clipped>{name}</Clipped>
              </span>
              {note === null || isKnown ? null : (
                <span className="text-muted text-xs">{note}</span>
              )}
            </Pick>
          );
        })}
      </PickList>
      <p className="text-muted text-xs leading-normal">
        Each one gets a folder of its own in the bucket, by its name.
      </p>
    </div>
  );
};

const SOURCES = [
  { key: "made", label: "Use a new one" },
  { key: "own", label: "I have one already" },
] as const;

type Source = (typeof SOURCES)[number]["key"];

interface PasswordDraft {
  readonly isSaved: boolean;
  readonly made: string;
  readonly own: string;
  readonly source: Source;
}

const newPassword = () =>
  ({
    isSaved: false,
    made: makePassword(),
    own: "",
    source: "made",
  }) satisfies PasswordDraft;

interface PasswordProps {
  draft: PasswordDraft;
  hasOthers: boolean;
  ids: { readonly own: string; readonly saved: string };
  moved: readonly string[];
  onDraft: (draft: PasswordDraft) => void;
  shown: boolean;
}

const Password = ({
  draft,
  hasOthers,
  ids,
  moved,
  onDraft,
  shown,
}: PasswordProps) => (
  <>
    <div className="flex">
      <Choice
        className={SEGMENT}
        label={BACKUP_SETUP_STEPS[2]}
        onChoose={(source) => {
          onDraft({ ...draft, source });
        }}
        options={SOURCES}
        value={draft.source}
      />
    </div>
    {draft.source === "made" ? (
      <div className={`flex flex-col gap-3 ${ARRIVE}`} key="made">
        <p className="text-muted text-sm leading-normal">
          This browser made it, and the hub never sees it. Each machine keeps a
          copy to back up with. Once a machine is lost, only your copy opens its
          backups, and nobody can make it again.
        </p>
        <Command label="Copy the password" text={draft.made} />
        <Tick
          id={ids.saved}
          label="I saved it somewhere else"
          on={draft.isSaved}
          onPress={() => {
            onDraft({ ...draft, isSaved: !draft.isSaved });
          }}
          why="In a password manager, for example. This page does not show it again."
        />
        {hasOthers ? (
          <p className="text-muted text-sm leading-normal">
            Your other machines keep the password they have. To open every
            backup with one password, choose “I have one already” and give
            theirs.
          </p>
        ) : null}
      </div>
    ) : (
      <div className={ARRIVE} key="own">
        <Input
          hint="The one that opens the backups in this bucket now, or one you want every machine to use."
          id={ids.own}
          label="Password"
          onChange={(own) => {
            onDraft({ ...draft, own });
          }}
          placeholder=""
          problem={passwordProblem(draft.own) ?? undefined}
          secret
          shown={shown}
          value={draft.own}
        />
      </div>
    )}
    {moved.length === 0 ? null : (
      <p className={`text-muted text-sm leading-normal ${ARRIVE}`}>
        {`${listed(moved)} ${moved.length === 1 ? "backs" : "back"} up already. Those backups stay where they are, and only the password from before opens them. The machine keeps it beside the new one, so save it somewhere else too if you still want them.`}
      </p>
    )}
  </>
);

const machinesText = (count: number) =>
  count === 1 ? "1 machine" : `${count} machines`;

const MOST_NAMED = 3;

const movedOf = (chosen: readonly Machine[]) => {
  const names = chosen.flatMap(({ backupSetup, name }) =>
    (backupSetup?.place ?? null) === null ? [] : [name]
  );

  return names.length > MOST_NAMED
    ? [
        ...names.slice(0, MOST_NAMED - 1),
        `${names.length - MOST_NAMED + 1} more`,
      ]
    : names;
};

interface SendRowProps {
  isGoing: boolean;
  isInDialog: boolean;
  isWaiting: boolean;
  left: number;
  stopped: number;
  turned: number;
}

const noteFor = ({
  isGoing,
  isInDialog,
  isWaiting,
  left,
  turned,
}: SendRowProps) => {
  if (isGoing) {
    return `You can ${isInDialog ? "close this" : "leave this page"}. Each machine goes on by itself.`;
  }

  if (left === 0) {
    return turned === 0
      ? "Pick a machine first."
      : "Backups are on. Each machine makes one every night from now on.";
  }

  return isWaiting
    ? "Save the password first, and tick that you did."
    : `On ${machinesText(left)}. The hub passes the settings on sealed, and cannot read them.`;
};

const SendRow = (props: SendRowProps) => {
  const { isGoing, isWaiting, left, stopped, turned } = props;
  const again = left === 1 ? "Try again" : `Try ${left} again`;
  const see = useRef<HTMLAnchorElement>(null);

  useFocusNext(see, isGoing);

  return (
    <ActionRow note={<output>{noteFor(props)}</output>}>
      {left === 0 && turned > 0 && !isGoing ? (
        <PageLink
          className={PRIMARY}
          href={hrefOf({ kind: "backups" })}
          ref={see}
        >
          See backups
        </PageLink>
      ) : (
        <button
          aria-busy={isGoing}
          aria-disabled={isGoing || left === 0 || isWaiting}
          className={PRIMARY}
          type="submit"
        >
          <BusyLabel
            busy={isGoing}
            idle={
              stopped > 0 && stopped === left
                ? again
                : MEMORY_ACTS["turn-on"].idle
            }
            working={MEMORY_ACTS["turn-on"].busy}
          />
        </button>
      )}
    </ActionRow>
  );
};

const focusOn = (id: string) => {
  document.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.focus();
};

interface Picks {
  readonly freshAtFirst: ReadonlySet<string>;
  readonly picked: ReadonlySet<string>;
}

const firstPicks = (machines: readonly Machine[], only: string | undefined) => {
  const freshAtFirst = new Set(freshIn(machines));

  return {
    freshAtFirst,
    picked: only === undefined ? freshAtFirst : new Set([only]),
  } satisfies Picks;
};

interface FormProps extends Pick<BackupSetupProps, "heading" | "place"> {
  machines: readonly Machine[];
  only: string | undefined;
}

const EMPTY_AT = {
  r2: { ...EMPTY_PLACE, kind: "r2" },
  s3: { ...EMPTY_PLACE, kind: "s3" },
} as const satisfies Record<PlaceDraft["kind"], PlaceDraft>;

const Form = ({
  heading = "h2",
  machines,
  only,
  place = EMPTY_PLACE.kind,
}: FormProps) => {
  const id = useId();
  const results = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<PlaceDraft>(EMPTY_AT[place]);
  const [picks, setPicks] = useState<Picks>(() => firstPicks(machines, only));
  const [password, setPassword] = useState<PasswordDraft>(newPassword);
  const [tried, setTried] = useState(false);
  const [asks, setAsks] = useState(0);
  const [sent, setSent] = useState<ReadonlyMap<string, string>>(new Map());
  const turnings = useTurnings();

  useEffect(() => {
    turningOnStore.forgetDone();
  }, []);

  useEffect(() => {
    if (asks > 0) {
      results.current?.scrollIntoView({ block: "nearest" });
    }
  }, [asks]);

  const isInDialog = use(AroundContext) !== null;
  const { freshAtFirst, picked } = picks;
  const idOf = (field: Field | "own" | "saved") => `${id}-${field}`;
  const problems = placeProblems(draft);
  const { isSaved, made, own, source } = password;
  const words = source === "made" ? made : own;

  const chosen = machines.filter(
    (machine) => setupStand(machine).can && picked.has(machine.name)
  );

  const left = chosen.filter(({ name }) => {
    const turning = turnings.get(name);

    return !isTurning(turning) && turning?.phase !== "on";
  });

  const shown = machines.filter(({ name }) => turnings.has(name));
  const isGoing = shown.some(({ name }) => isTurning(turnings.get(name)));
  const isStopped = left.some(({ name }) => turnings.has(name));

  useAddPhase(phaseOf(isGoing, isStopped));

  const hasKept = ({ name }: Machine) => {
    const turning = turnings.get(name);

    return turning?.phase === "stopped" && turning.kept;
  };

  const isKept = (machine: Machine) => {
    const { name } = machine;

    if (!hasKept(machine)) {
      return false;
    }

    const before = sent.get(name);

    return before === undefined
      ? draft === EMPTY_AT[place]
      : before === JSON.stringify(placeFor(draft, words, name));
  };

  const isWaiting =
    source === "made" && !isSaved && !(left.length > 0 && left.every(isKept));

  const wrongField = () => {
    const [first] = problems.keys();

    if (first !== undefined) {
      return first;
    }

    if (isWaiting) {
      return "saved" as const;
    }

    return source === "own" && passwordProblem(own) !== null
      ? ("own" as const)
      : null;
  };

  const turnOn = (asked: readonly Machine[]) => {
    const anew = asked.filter((machine) => !isKept(machine));
    const wrong = anew.length === 0 ? null : wrongField();

    if (wrong !== null) {
      setTried(true);
      focusOn(idOf(wrong));

      return;
    }

    const places = new Map(
      anew.map(({ name }) => [name, placeFor(draft, words, name)])
    );

    setTried(false);
    setAsks(asks + 1);
    setSent(
      new Map([
        ...sent,
        ...[...places].map(
          ([name, goesTo]) => [name, JSON.stringify(goesTo)] as const
        ),
      ])
    );
    turningOnStore.turnOn(
      asked.map((machine) => ({
        machine: { name: machine.name, sealTo: machine.backupSetup?.sealTo },
        place: places.get(machine.name) ?? null,
        was: lastRunAt(machine),
      }))
    );
  };

  return (
    <form
      className="@container flex max-w-(--measure) flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault();

        if (left.length > 0 && !isGoing && !isWaiting) {
          turnOn(left);
        }
      }}
    >
      <p className="text-muted text-sm leading-normal">
        Every night, each machine copies what Claude Code, T3 Code, Codex and
        other agents remember to storage of yours, and encrypts it first. Code
        you have not pushed is not in it.{" "}
        <DocsLink to="backup.md#choose-what-it-backs-up">
          What is in it
        </DocsLink>
      </p>
      <ol className="flex flex-col gap-8">
        <Step heading={heading} number={1} title={BACKUP_SETUP_STEPS[0]}>
          <div className="flex">
            <Choice
              className={SEGMENT}
              label={BACKUP_SETUP_STEPS[0]}
              onChoose={(kind) => {
                setDraft({ ...draft, kind });
              }}
              options={PLACES}
              value={draft.kind}
            />
          </div>
          <PlaceFields
            draft={draft}
            idOf={idOf}
            onDraft={setDraft}
            problems={problems}
            shown={tried}
          />
        </Step>
        <Step heading={heading} number={2} title={BACKUP_SETUP_STEPS[1]}>
          <MachinesPicked
            freshAtFirst={freshAtFirst}
            machines={machines}
            onPicked={(next) => {
              setPicks({ freshAtFirst, picked: next });
            }}
            picked={picked}
          />
        </Step>
        <Step heading={heading} number={3} title={BACKUP_SETUP_STEPS[2]}>
          <Password
            draft={password}
            hasOthers={machines.some(
              ({ backupSetup, name }) =>
                (backupSetup?.place ?? null) !== null && !picked.has(name)
            )}
            ids={{ own: idOf("own"), saved: idOf("saved") }}
            moved={movedOf(left.filter((machine) => !hasKept(machine)))}
            onDraft={setPassword}
            shown={tried}
          />
        </Step>
      </ol>
      <SendRow
        isGoing={isGoing}
        isInDialog={isInDialog}
        isWaiting={isWaiting}
        left={left.length}
        stopped={left.filter(({ name }) => turnings.has(name)).length}
        turned={shown.length}
      />
      {shown.length === 0 ? null : (
        <div className={ARRIVE} ref={results}>
          <TurningRows
            machines={shown}
            onAgain={(machine) => {
              turnOn([machine]);
            }}
            turnings={turnings}
          />
        </div>
      )}
    </form>
  );
};

interface BackupSetupProps {
  /** `h3` in the add dialog, whose title is the `h2`. */
  heading?: "h2" | "h3";
  machine: string | undefined;
  machines: readonly Machine[];
  /** The kind of place it opens on, or the first when it is left out. */
  place?: PlaceDraft["kind"];
}

/**
 * Turning on the backups of what agents remember, on many machines at once: where they go, which
 * machines, and the password that opens them, then how each machine is doing. The keys and the
 * password stay in this component alone, so they are gone once the person leaves the page. It picks
 * `machine` at first, or without one each machine that has no backups yet.
 */
export const BackupSetup = ({
  machine,
  machines,
  ...rest
}: BackupSetupProps) => {
  const may = useMay();

  if (!may("backup-memory")) {
    return (
      <RoleNote ask="backup-memory" what="Setting up backups">
        <PageLink className={TEXT_LINK} href={hrefOf({ kind: "backups" })}>
          See backups
        </PageLink>
      </RoleNote>
    );
  }

  return canSeal() ? (
    <Form
      {...rest}
      machines={machines.filter((each) => !isTailscaleOnly(each))}
      only={machine}
    />
  ) : (
    <EmptyCard>
      Open the hub over https to set up backups. The browser seals the settings,
      and only does it there. Or set them up on the machine itself.{" "}
      <DocsLink to="backup.md">Back up from the machine</DocsLink>
    </EmptyCard>
  );
};
