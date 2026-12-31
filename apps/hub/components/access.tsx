"use client";

import { useId, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import {
  Ask,
  useAnchor,
  useFocusBack,
  useFocusNext,
} from "@/components/actions";
import { FIELD } from "@/components/form";
import {
  BusyLabel,
  PRIMARY,
  SMALL_ACTION,
  SMALL_QUIET_END,
} from "@/components/frame";
import { Outline } from "@/components/icons";
import { Refusal } from "@/components/mark";
import { Select } from "@/components/select";
import { Setting, SettingCard } from "@/components/setting";
import {
  FEW_SETTINGS,
  ShowAll,
  ShowAllRow,
  useFirstRows,
  useIsNew,
} from "@/components/show-all";
import { PersonMark } from "@/components/sidebar";
import { SMALL_SELECT, TOOL_SELECT } from "@/components/tab-parts";
import {
  aboutAllowed,
  aboutWaiting,
  addedText,
  ALLOW_FORM,
  allowedAbout,
  allowedIn,
  disallowQuestion,
  domainQuestion,
  DOOR,
  DOOR_ABOUT,
  DOOR_OPTIONS,
  doorNamed,
  refuseQuestion,
  requestAccepting,
  requestAllowing,
  requestDisallowing,
  requestDoor,
  requestRefusing,
  waitingName,
} from "@/lib/access";
import type { Access, Allowed, Door, Waiting } from "@/lib/access";
import type { SignedIn } from "@/lib/auth";
import { createKept, useKeptWords } from "@/lib/kept";
import { ago } from "@/lib/machines";
import { catchFocus } from "@/lib/page-focus";
import { ROLE_LABEL, ROLE_OPTIONS, roleNamed } from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { getNow, getServerNow, subscribe } from "@/lib/store";

/** What came of a change to who may come in. */
export type AccessOutcome = Awaited<
  ReturnType<
    | typeof requestAccepting
    | typeof requestAllowing
    | typeof requestDisallowing
    | typeof requestDoor
    | typeof requestRefusing
  >
>;

type OnSettled = (outcome: AccessOutcome, about: string) => Promise<void>;

const FEW = 5;

const Titled = ({
  children,
  count,
  title,
}: {
  children: ReactNode;
  count?: number;
  title: string;
}) => {
  const id = useId();

  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 className="text-muted flex gap-2 text-sm" id={id}>
        {title}
        {count === undefined ? null : (
          <span className="tabular-nums">{count}</span>
        )}
      </h2>
      {children}
    </section>
  );
};

const About = ({
  children,
  refusal,
}: {
  children: ReactNode;
  refusal: string | undefined;
}) => (
  <span className="block wrap-anywhere">
    {children}
    {refusal === undefined ? null : (
      <span className="mt-1 block">
        <Refusal>{refusal}</Refusal>
      </span>
    )}
  </span>
);

interface RequestRowProps {
  now: number;
  onAct: () => void;
  onSettled: OnSettled;
  refusal: string | undefined;
  waiting: Waiting;
}

const RequestRow = ({
  now,
  onAct,
  onSettled,
  refusal,
  waiting,
}: RequestRowProps) => {
  const [role, setRole] = useState<Role>("viewer");
  const [isAsking, setIsAsking] = useState(false);
  const [doing, setDoing] = useState<"accept" | "refuse" | null>(null);
  const { attach, element, ref } = useAnchor();
  const accept = useRef<HTMLButtonElement>(null);
  const sending = doing !== null;
  const name = waitingName(waiting);

  useFocusNext(ref, isAsking || doing === "refuse");
  useFocusNext(accept, doing === "accept");

  const letIn = async () => {
    onAct();
    setDoing("accept");
    await onSettled(
      await requestAccepting(waiting, role),
      aboutWaiting(waiting)
    );
    setDoing(null);
  };

  const sayNo = async () => {
    onAct();
    setIsAsking(false);
    setDoing("refuse");
    await onSettled(await requestRefusing(waiting), aboutWaiting(waiting));
    setDoing(null);
  };

  return (
    <Setting
      about={
        <About refusal={refusal}>
          {waiting.note === "" ? null : (
            <span className="text-fg block text-sm" dir="auto">
              {waiting.note}
            </span>
          )}
          {`Asked ${ago(waiting.askedAt, now)} · GitHub id ${waiting.id}`}
        </About>
      }
      mark={
        <PersonMark
          user={{ id: waiting.id, image: null, login: name, name: "" }}
        />
      }
      name={name}
    >
      <Select
        className={SMALL_SELECT}
        disabled={sending}
        label={`What ${name} may do once in`}
        labelShown={false}
        onChoose={(value) => {
          setRole((was) => roleNamed(value) ?? was);
        }}
        options={ROLE_OPTIONS}
        value={role}
      />
      <button
        aria-busy={doing === "accept"}
        aria-label={`Accept ${name}`}
        className={SMALL_ACTION}
        disabled={sending}
        onClick={() => {
          void letIn();
        }}
        ref={accept}
        type="button"
      >
        <BusyLabel busy={doing === "accept"} idle="Accept" working="Adding…" />
      </button>
      <button
        aria-busy={doing === "refuse"}
        aria-expanded={isAsking}
        aria-label={`Say no to ${name}`}
        className={SMALL_ACTION}
        disabled={sending}
        onClick={() => {
          setIsAsking((was) => !was);
        }}
        ref={attach}
        type="button"
      >
        <BusyLabel busy={doing === "refuse"} idle="Say no" working="Saying…" />
      </button>
      <Ask
        anchor={element}
        confirmLabel="Say no"
        message={refuseQuestion(waiting)}
        onCancel={() => {
          setIsAsking(false);
        }}
        onConfirm={() => {
          void sayNo();
        }}
        open={isAsking}
        sending={sending}
      />
    </Setting>
  );
};

interface RequestsProps extends Pick<RequestRowProps, "onAct" | "onSettled"> {
  refused: ReadonlyMap<string, string>;
  requests: readonly Waiting[];
}

/** Who asked to join and waits for an answer, the one who waits longest first. Nothing when nobody does. */
export const Requests = ({ refused, requests, ...acts }: RequestsProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);
  const list = useId();

  const { shown, toggle } = useFirstRows(requests, {
    few: FEW,
    isKept: (waiting) => refused.has(aboutWaiting(waiting)),
  });

  if (requests.length === 0) {
    return null;
  }

  return (
    <Titled count={requests.length} title="Asked to join">
      <SettingCard id={list}>
        {shown.map((waiting) => (
          <RequestRow
            key={waiting.id}
            now={now}
            refusal={refused.get(aboutWaiting(waiting))}
            waiting={waiting}
            {...acts}
          />
        ))}
      </SettingCard>
      <ShowAll
        className={`${SMALL_ACTION} self-start`}
        list={list}
        toggle={toggle}
      />
    </Titled>
  );
};

interface DoorRowProps {
  door: Door;
  onSettled: OnSettled;
  refusal: string | undefined;
}

const DoorRow = ({ door, onSettled, refusal }: DoorRowProps) => {
  const [changing, setChanging] = useState<Door | null>(null);
  const shown = changing ?? door;

  useFocusBack(changing !== null);

  const change = async (to: Door) => {
    setChanging(to);
    await onSettled(await requestDoor(to), DOOR);
    setChanging(null);
  };

  return (
    <Setting
      about={<About refusal={refusal}>{DOOR_ABOUT[shown]}</About>}
      name="Who may sign in"
    >
      <Select
        className={TOOL_SELECT}
        disabled={changing !== null}
        label="Who may sign in"
        labelShown={false}
        onChoose={(value) => {
          const to = doorNamed(value);

          if (to !== undefined && to !== door && changing === null) {
            void change(to);
          }
        }}
        options={DOOR_OPTIONS}
        value={shown}
      />
    </Setting>
  );
};

const UNREAD =
  "Type a GitHub login, an email or a domain, such as example.com.";

const OWNER_BY_NAME =
  "Name an owner by their GitHub login. An email or a domain can make a Member at most.";

const HOW =
  "They sign in with GitHub and need no link. GitHub has to have verified the address.";

const problemOf = (typed: string, role: Role, allowed: readonly Allowed[]) => {
  const named = allowedIn(typed);

  if (named === null) {
    return UNREAD;
  }

  if (
    allowed.some(
      (each) =>
        each.kind === named.kind &&
        each.for.toLowerCase() === named.for.toLowerCase()
    )
  ) {
    return `${named.for} is on the list already. Take that row out first to give it another role.`;
  }

  return role === "owner" && named.kind !== "account" ? OWNER_BY_NAME : null;
};

const useKeptRole = createKept<Role>();

interface AllowFormProps {
  allowed: readonly Allowed[];
  onEdit: () => void;
  onSettled: OnSettled;
  refusal: string | null;
}

const AllowForm = ({ allowed, onEdit, onSettled, refusal }: AllowFormProps) => {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped, letGoOfTyped] = useKeptWords("allow", "");
  const [role, setRole, letGoOfRole] = useKeptRole("allow", "viewer");
  const [isTried, setIsTried] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const sending = phase === "sending";
  const [added, setAdded] = useState<Allowed | null>(null);
  const { attach, element } = useAnchor();
  const problem = isTried ? problemOf(typed, role, allowed) : null;
  const said = problem ?? refusal;
  const named = allowedIn(typed);

  const edited = () => {
    setIsTried(false);
    setIsAsking(false);
    setAdded(null);
    onEdit();
  };

  const add = async () => {
    if (named === null) {
      return;
    }

    setIsAsking(false);
    setPhase("sending");
    const outcome = await requestAllowing(named, role);

    if (outcome.ok) {
      letGoOfTyped();
      letGoOfRole();
    }

    await onSettled(outcome, ALLOW_FORM);
    setPhase("idle");

    if (outcome.ok) {
      setTyped("");
      setAdded(outcome.value);
    }

    catchFocus(input.current);
  };

  const submit = () => {
    const isWrong = problemOf(typed, role, allowed) !== null;
    setIsTried(isWrong);

    if (isWrong) {
      input.current?.focus();
    } else if (named?.kind === "domain") {
      setIsAsking((was) => !was);
    } else {
      void add();
    }
  };

  const note = () => {
    if (said !== null) {
      return <Refusal>{said}</Refusal>;
    }

    return added === null ? HOW : addedText(added);
  };

  return (
    <li>
      <form
        aria-label="Add to the allow list"
        className="flex flex-col gap-2 px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();

          if (!sending) {
            submit();
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-[1_1_16rem]">
            <input
              aria-describedby={`${id}-note`}
              aria-invalid={said !== null}
              aria-label="GitHub login, email or domain"
              autoCapitalize="none"
              autoComplete="off"
              className={FIELD}
              onChange={({ target }) => {
                setTyped(target.value);
                edited();
              }}
              placeholder="GitHub login, email or domain"
              readOnly={sending}
              ref={input}
              spellCheck={false}
              value={typed}
            />
          </div>
          <Select
            className={TOOL_SELECT}
            disabled={sending}
            label="What they may do once in"
            labelShown={false}
            onChoose={(value) => {
              setRole((was) => roleNamed(value) ?? was);
              edited();
            }}
            options={ROLE_OPTIONS}
            value={role}
          />
          <button
            aria-busy={sending}
            aria-expanded={named?.kind === "domain" ? isAsking : undefined}
            className={PRIMARY}
            disabled={sending || typed.trim() === ""}
            ref={attach}
            type="submit"
          >
            <BusyLabel busy={sending} idle="Add to list" working="Adding…" />
          </button>
        </div>
        <div
          aria-live="polite"
          className="text-muted text-xs leading-normal wrap-anywhere"
          id={`${id}-note`}
        >
          {note()}
        </div>
      </form>
      <Ask
        anchor={element}
        confirmLabel="Let them in"
        message={named === null ? "" : domainQuestion(named.for, role)}
        onCancel={() => {
          setIsAsking(false);
        }}
        onConfirm={() => {
          void add();
        }}
        open={isAsking}
        sending={sending}
      />
    </li>
  );
};

const KIND_MARK = {
  account: <Outline className="size-4" name="user" />,
  domain: <Outline className="size-4" name="globe" />,
  email: "@",
} satisfies Record<Allowed["kind"], ReactNode>;

interface AllowedRowProps {
  isYou: boolean;
  onSettled: OnSettled;
  refusal: string | undefined;
  row: Allowed;
}

const AllowedRow = ({ isYou, onSettled, refusal, row }: AllowedRowProps) => {
  const [isAsking, setIsAsking] = useState(false);
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const sending = phase === "sending";
  const { attach, element, ref } = useAnchor();

  useFocusNext(ref, isAsking || sending);

  const takeOut = async () => {
    setIsAsking(false);
    setPhase("sending");
    await onSettled(await requestDisallowing(row), aboutAllowed(row));
    setPhase("idle");
  };

  return (
    <Setting
      about={<About refusal={refusal}>{allowedAbout(row)}</About>}
      mark={
        <span className="edge text-muted grid size-7 shrink-0 place-items-center rounded-full">
          {KIND_MARK[row.kind]}
        </span>
      }
      name={row.for}
    >
      <span className="mr-2">{ROLE_LABEL[row.role]}</span>
      <button
        aria-busy={sending}
        aria-expanded={isAsking}
        aria-label={`Take ${row.for} off the list`}
        className={SMALL_QUIET_END}
        disabled={sending}
        onClick={() => {
          setIsAsking((was) => !was);
        }}
        ref={attach}
        type="button"
      >
        <BusyLabel busy={sending} idle="Take off" working="Ending…" />
      </button>
      <Ask
        anchor={element}
        confirmLabel="Take off"
        message={disallowQuestion(row, isYou)}
        onCancel={() => {
          setIsAsking(false);
        }}
        onConfirm={() => {
          void takeOut();
        }}
        open={isAsking}
        sending={sending}
      />
    </Setting>
  );
};

interface AllowListProps extends AllowFormProps {
  access: Access;
  note: ReactNode;
  refused: ReadonlyMap<string, string>;
  user: SignedIn | null;
}

/** Who comes in without a link: the switch that lets strangers ask, and the allow list under it. */
export const AllowList = ({
  access: { allowed, door },
  note,
  onSettled,
  refused,
  user,
  ...form
}: Omit<AllowListProps, "allowed">) => {
  const list = useId();
  const isNew = useIsNew(allowed.map(({ id }) => id));

  const { shown, toggle } = useFirstRows(allowed.toReversed(), {
    few: FEW_SETTINGS,
    isKept: (row) => isNew(row.id) || refused.has(aboutAllowed(row)),
  });

  return (
    <Titled title="Without a link">
      <SettingCard id={list} note={note}>
        <DoorRow
          door={door}
          onSettled={onSettled}
          refusal={refused.get(DOOR)}
        />
        <AllowForm allowed={allowed} onSettled={onSettled} {...form} />
        {shown.map((row) => (
          <AllowedRow
            isYou={
              row.kind === "account" &&
              row.for.toLowerCase() === user?.login.toLowerCase()
            }
            key={row.id}
            onSettled={onSettled}
            refusal={refused.get(aboutAllowed(row))}
            row={row}
          />
        ))}
        <ShowAllRow list={list} toggle={toggle} what="on the list" />
      </SettingCard>
    </Titled>
  );
};
