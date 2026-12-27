"use client";

import { useId, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { Ask, useAnchor, useFocusBack } from "@/components/actions";
import { FIELD } from "@/components/form";
import {
  ACTION,
  Badge,
  BusyLabel,
  CARD,
  CardFoot,
  Choice,
  PRIMARY,
} from "@/components/frame";
import { Outline } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { Refresh } from "@/components/pages";
import { RoleNote } from "@/components/role";
import { Select } from "@/components/select";
import { Setting, SettingCard, SettingWords } from "@/components/setting";
import { PersonMark } from "@/components/sidebar";
import { TOOL_SELECT } from "@/components/tab-parts";
import type { SignedIn } from "@/lib/auth";
import { meStore } from "@/lib/me-store";
import { useMay } from "@/lib/my-role";
import {
  leaveQuestion,
  loginIn,
  lowerQuestion,
  personName,
  requestAdd,
  requestLeave,
  requestRole,
} from "@/lib/people";
import type { Person } from "@/lib/people";
import { getServerPeople, peopleStore } from "@/lib/people-store";
import { may, ROLE_ABOUT, ROLE_LABEL, ROLES } from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { markSignedOut } from "@/lib/store";

const ROLE_OPTIONS = ROLES.map((role) => ({
  key: role,
  label: ROLE_LABEL[role],
  value: role,
}));

const roleOf = (value: string) => ROLES.find((role) => role === value);

interface Said {
  readonly about: string | null;
  readonly message: string;
  readonly ok: boolean;
}

type Outcome = Awaited<
  ReturnType<typeof requestAdd | typeof requestLeave | typeof requestRole>
>;

const Refusal = ({ children }: { children: ReactNode }) => (
  <span className="text-fg flex items-start gap-2" role="alert">
    <SeverityMark severity="urgent" />
    <span className="min-w-0 wrap-anywhere">{children}</span>
  </span>
);

interface AddPersonProps {
  onEdit: () => void;
  onSettled: (outcome: Outcome, about: null) => Promise<void>;
  said: Said | null;
}

const AddPerson = ({ onEdit, onSettled, said }: AddPersonProps) => {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [phase, setPhase] = useState<"idle" | "sending" | "unread">("idle");
  const sending = phase === "sending";

  const add = async () => {
    const login = loginIn(typed);

    if (login === null) {
      setPhase("unread");
      input.current?.focus();

      return;
    }

    setPhase("sending");
    const outcome = await requestAdd(login, role);
    await onSettled(outcome, null);
    setPhase("idle");

    if (outcome.ok) {
      setTyped("");
    }

    input.current?.focus();
  };

  const note = () => {
    if (phase === "unread") {
      return (
        <Refusal>
          A GitHub login has letters, digits and hyphens, such as octocat.
        </Refusal>
      );
    }

    if (said === null) {
      return ROLE_ABOUT[role];
    }

    return said.ok ? said.message : <Refusal>{said.message}</Refusal>;
  };

  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <div className="flex flex-wrap items-end gap-4 p-4">
        <div className="flex min-w-0 flex-[1_1_14rem] flex-col gap-2">
          <label className="text-muted text-sm" htmlFor={id}>
            GitHub login
          </label>
          <input
            aria-describedby={`${id}-note`}
            aria-invalid={phase === "unread"}
            autoCapitalize="none"
            autoComplete="off"
            className={FIELD}
            id={id}
            onChange={({ target }) => {
              setTyped(target.value);
              setPhase("idle");
              onEdit();
            }}
            placeholder="octocat"
            readOnly={sending}
            ref={input}
            spellCheck={false}
            value={typed}
          />
        </div>
        <Choice
          label="What they may do"
          onChoose={setRole}
          options={ROLE_OPTIONS}
          value={role}
        />
      </div>
      <CardFoot
        note={
          <div aria-live="polite" id={`${id}-note`}>
            {note()}
          </div>
        }
      >
        <button
          aria-busy={sending}
          className={PRIMARY}
          disabled={sending || typed.trim() === ""}
          type="submit"
        >
          <BusyLabel busy={sending} idle="Add" working="Adding…" />
        </button>
      </CardFoot>
    </form>
  );
};

type Asking =
  | { readonly kind: "leave" }
  | { readonly kind: "lower"; readonly to: Role };

interface PersonActsProps {
  isYou: boolean;
  onSettled: (outcome: Outcome, about: string) => Promise<void>;
  person: Person;
}

const PersonActs = ({ isYou, onSettled, person }: PersonActsProps) => {
  const [asking, setAsking] = useState<Asking | null>(null);
  const [changing, setChanging] = useState<Role | null>(null);
  const [leaving, setLeaving] = useState(false);
  const sending = leaving || changing !== null;
  const { attach, element, ref } = useAnchor();
  const name = personName(person);

  useFocusBack(ref, asking !== null || sending);

  const change = async (to: Role) => {
    setAsking(null);
    setChanging(to);
    await onSettled(await requestRole(person, to), person.id);
    setChanging(null);
  };

  const leave = async () => {
    setAsking(null);
    setLeaving(true);
    await onSettled(await requestLeave(person), person.id);
    setLeaving(false);
  };

  const confirm = async () => {
    await (asking?.kind === "lower" ? change(asking.to) : leave());
  };

  return (
    <>
      <Select
        className={TOOL_SELECT}
        disabled={leaving}
        label={`What ${name} may do`}
        labelShown={false}
        onChoose={(value) => {
          const to = roleOf(value);

          if (to === undefined || to === person.role || sending) {
            return;
          }

          if (isYou && !may(to, "change-role")) {
            setAsking({ kind: "lower", to });
          } else {
            void change(to);
          }
        }}
        options={ROLE_OPTIONS}
        value={changing ?? person.role}
      />
      <button
        aria-busy={leaving}
        aria-expanded={asking !== null}
        aria-label={`Remove ${name}`}
        className={ACTION}
        disabled={sending}
        onClick={() => {
          setAsking((was) => (was === null ? { kind: "leave" } : null));
        }}
        ref={attach}
        type="button"
      >
        <BusyLabel busy={leaving} idle="Remove" working="Removing…" />
      </button>
      <Ask
        anchor={element}
        confirmLabel={
          asking?.kind === "lower" ? `Make me a ${asking.to}` : "Remove"
        }
        message={
          asking?.kind === "lower"
            ? lowerQuestion(asking.to)
            : leaveQuestion(person, isYou)
        }
        onCancel={() => {
          setAsking(null);
        }}
        onConfirm={() => {
          void confirm();
        }}
        open={asking !== null}
        sending={sending}
      />
    </>
  );
};

const NOBODY_MARK = (
  <span className="edge text-muted grid size-7 shrink-0 place-items-center rounded-full">
    <Outline className="size-4" name="user" />
  </span>
);

const markOf = ({ id, login }: Person, you: SignedIn | null) => {
  if (you !== null) {
    return <PersonMark user={you} />;
  }

  return login === null ? (
    NOBODY_MARK
  ) : (
    <PersonMark user={{ id, login, image: null, name: "" }} />
  );
};

const aboutOf = (person: Person, you: SignedIn | null) => {
  const login = person.login ?? you?.login;

  return [
    you === null || you.name === "" ? null : login,
    login === undefined ? null : `GitHub id ${person.id}`,
    person.isFixed ? "Named in the hub’s settings" : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
};

interface PersonRowProps extends Omit<PersonActsProps, "isYou"> {
  said: Said | null;
  you: SignedIn | null;
}

const PersonRow = ({ onSettled, person, said, you }: PersonRowProps) => {
  const mayChange = useMay();
  const about = aboutOf(person, you);

  return (
    <Setting
      about={
        <>
          {about}
          {said === null ? null : (
            <span className="mt-1 block">
              <Refusal>{said.message}</Refusal>
            </span>
          )}
        </>
      }
      mark={markOf(person, you)}
      name={
        <span className="flex flex-wrap items-center gap-2">
          {you === null ? personName(person) : you.name || you.login}
          {you === null ? null : <Badge>You</Badge>}
        </span>
      }
    >
      {person.isFixed || !mayChange("change-role") ? (
        ROLE_LABEL[person.role]
      ) : (
        <PersonActs
          isYou={you !== null}
          onSettled={onSettled}
          person={person}
        />
      )}
    </Setting>
  );
};

interface PeopleProps {
  /** Where the owners that the hub's settings name are changed. */
  note: ReactNode;
  user: SignedIn | null;
}

const refreshPeople = async () => {
  await peopleStore.refresh();
};

const LIST_WORDS = [7, 9, 8];

export const People = ({ note, user }: PeopleProps) => {
  const { people, why } = useSyncExternalStore(
    peopleStore.subscribe,
    peopleStore.getState,
    getServerPeople
  );

  const [said, setSaid] = useState<Said | null>(null);
  const list = useRef<HTMLElement>(null);
  const mayChange = useMay();

  const settle = async (outcome: Outcome, about: string | null) => {
    if (!outcome.ok && outcome.signedOut) {
      markSignedOut();

      return;
    }

    if (outcome.ok) {
      setSaid(
        about === null ? { about, message: outcome.value, ok: true } : null
      );
    } else {
      setSaid({ about, message: outcome.message, ok: false });
    }

    await Promise.all([peopleStore.refresh(), meStore.refresh()]);

    const isThere = peopleStore
      .getState()
      .people?.some(({ id }) => id === about);

    const mayStill = may(meStore.getState().user?.role, "change-role");

    if (about !== null && !(isThere === true && mayStill)) {
      list.current?.focus({ preventScroll: true });
    }
  };

  const failed =
    why === null ? null : (
      <div className="flex flex-col items-start gap-3" role="alert">
        <p className="text-muted text-sm">{why}</p>
        <Refresh label="Try again" onRefresh={refreshPeople} />
      </div>
    );

  const loose =
    said !== null && people?.some(({ id }) => id === said.about) !== true
      ? said
      : null;

  return (
    <>
      {mayChange("add-person") ? (
        <AddPerson
          onEdit={() => {
            setSaid(null);
          }}
          onSettled={settle}
          said={loose}
        />
      ) : (
        <>
          <RoleNote ask="add-person" what="Letting people in" />
          {loose === null || loose.ok ? null : (
            <p className="text-sm">
              <Refusal>{loose.message}</Refusal>
            </p>
          )}
        </>
      )}
      {failed}
      {people === null && failed === null ? (
        <SettingWords names={LIST_WORDS} />
      ) : null}
      {people === null ? null : (
        <section
          aria-label="Who may use this hub"
          className="outline-none"
          ref={list}
          tabIndex={-1}
        >
          <SettingCard note={note}>
            {people.map((person) => (
              <PersonRow
                key={person.id}
                onSettled={settle}
                person={person}
                said={said?.about === person.id ? said : null}
                you={person.id === user?.id ? user : null}
              />
            ))}
          </SettingCard>
        </section>
      )}
    </>
  );
};
