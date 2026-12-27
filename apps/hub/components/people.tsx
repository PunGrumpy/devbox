"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { Ask, useAnchor, useFocusNext } from "@/components/actions";
import { ACTION, Badge, BusyLabel } from "@/components/frame";
import { Outline } from "@/components/icons";
import { InviteForm, InviteRow } from "@/components/invites";
import type { Copying, InviteOutcome } from "@/components/invites";
import { Refusal } from "@/components/mark";
import { Refresh } from "@/components/pages";
import { RoleNote } from "@/components/role";
import { Select } from "@/components/select";
import { Setting, SettingCard, SettingWords } from "@/components/setting";
import { PersonMark } from "@/components/sidebar";
import { useStillRows } from "@/components/still-rows";
import { TOOL_SELECT } from "@/components/tab-parts";
import type { SignedIn } from "@/lib/auth";
import { ranOut } from "@/lib/invites";
import type { Invite } from "@/lib/invites";
import { invitesStore } from "@/lib/invites-store";
import { linkOf, madeInvitesStore } from "@/lib/made-invites";
import type { MadeLink } from "@/lib/made-invites";
import { meStore } from "@/lib/me-store";
import { useMay } from "@/lib/my-role";
import { catchFocus } from "@/lib/page-focus";
import {
  leaveQuestion,
  lowerQuestion,
  personName,
  requestLeave,
  requestRole,
} from "@/lib/people";
import type { Person } from "@/lib/people";
import { peopleStore } from "@/lib/people-store";
import { may, ROLE_LABEL, ROLE_OPTIONS, roleNamed } from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { getNow, getServerNow, markSignedOut, subscribe } from "@/lib/store";

interface Said {
  readonly about: string | null;
  readonly message: string;
}

type Outcome =
  | Awaited<ReturnType<typeof requestLeave | typeof requestRole>>
  | InviteOutcome;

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

  useFocusNext(ref, asking !== null || sending);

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
          const to = roleNamed(value);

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
      {mayChange("change-role") ? (
        <PersonActs
          isYou={you !== null}
          onSettled={onSettled}
          person={person}
        />
      ) : (
        ROLE_LABEL[person.role]
      )}
    </Setting>
  );
};

interface PeopleProps {
  note: ReactNode;
  user: SignedIn | null;
}

const refreshLists = async () => {
  await Promise.all([peopleStore.refresh(), invitesStore.refresh()]);
};

const subscribeNothing = () => () => null;

const useInvites = (mayInvite: boolean) =>
  useSyncExternalStore(
    mayInvite ? invitesStore.subscribe : subscribeNothing,
    invitesStore.getState,
    invitesStore.getServerState
  );

const useMadeInvites = () =>
  useSyncExternalStore(
    madeInvitesStore.subscribe,
    madeInvitesStore.getState,
    madeInvitesStore.getServerState
  );

const aboutInvite = ({ id }: Pick<Invite, "id">) => `invite ${id}`;

interface InviteRowsProps {
  invites: readonly Invite[];
  links: readonly MadeLink[];
  onMade: (made: Copying) => void;
  onSettled: (outcome: Outcome, about: string) => Promise<void>;
  said: Said | null;
  uncopied: string | null;
}

const InviteRows = ({
  invites,
  links,
  onMade,
  onSettled,
  said,
  uncopied,
}: InviteRowsProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);

  return invites.toReversed().map((invite) => {
    const about = aboutInvite(invite);

    return (
      <InviteRow
        invite={invite}
        isUncopied={uncopied === invite.id}
        key={about}
        made={ranOut(invite, now) ? null : linkOf(invite, links)}
        now={now}
        onMade={onMade}
        onSettled={async (outcome) => {
          await onSettled(outcome, about);
        }}
        refusal={said?.about === about ? said.message : null}
      />
    );
  });
};

interface UnreadProps {
  why: string;
}

const Unread = ({ why }: UnreadProps) => (
  <div className="flex flex-col items-start gap-3" role="alert">
    <p className="text-muted text-sm">{why}</p>
    <Refresh label="Try again" onRefresh={refreshLists} />
  </div>
);

const Behind = ({ children, why }: PropsWithChildren<UnreadProps>) => (
  <div className="flex flex-col items-start gap-2">
    <div>{children}</div>
    <output className="text-fg">{why}</output>
    <Refresh label="Try again" onRefresh={refreshLists} />
  </div>
);

const STORES = [peopleStore, invitesStore];

const aboutsNow = () => [
  ...(peopleStore.getState().rows ?? []).map(({ id }) => id),
  ...(invitesStore.getState().rows ?? []).map(aboutInvite),
];

const shownInvites = (
  { rows, why }: ReturnType<typeof invitesStore.getState>,
  links: readonly MadeLink[]
) => {
  const listed: readonly Invite[] = rows ?? [];

  return why === null
    ? listed
    : [
        ...listed,
        ...links.filter((link) => !listed.some(({ id }) => id === link.id)),
      ];
};

const LIST_WORDS = [7, 9, 8];

export const People = ({ note, user }: PeopleProps) => {
  const people = useSyncExternalStore(
    peopleStore.subscribe,
    peopleStore.getState,
    peopleStore.getServerState
  );

  const mayChange = useMay();
  const mayInvite = mayChange("add-invite");
  const invites = useInvites(mayInvite);
  const [said, setSaid] = useState<Said | null>(null);
  const [uncopied, setUncopied] = useState<string | null>(null);
  const list = useRef<HTMLElement>(null);
  const still = useStillRows(list, STORES);
  const links = useMadeInvites();

  const keepUncopied = ({ copied, id }: Copying) => {
    setUncopied(copied ? null : id);
  };

  const settle = async (outcome: Outcome, about: string | null) => {
    if (!outcome.ok && outcome.signedOut) {
      markSignedOut();

      return;
    }

    setSaid(outcome.ok ? null : { about, message: outcome.message });
    await Promise.all([refreshLists(), meStore.refresh()]);

    const mayStill = may(meStore.getState().user?.role, "change-role");

    if (!mayStill || (about !== null && !aboutsNow().includes(about))) {
      catchFocus(list.current);
    }
  };

  const rows = people.rows ?? [];
  const invited = mayInvite ? shownInvites(invites, links) : [];
  const why = people.why ?? invites.why;
  const isBehind = why !== null && people.rows !== null;

  const isAsking = [people, mayInvite ? invites : people].some(
    (each) => each.rows === null && each.why === null
  );

  const isPlaced =
    rows.some(({ id }) => id === said?.about) ||
    invited.some((each) => aboutInvite(each) === said?.about);

  const loose = said === null || isPlaced ? null : said.message;

  return (
    <>
      {mayInvite ? null : (
        <RoleNote ask="add-invite" what="Letting people in" />
      )}
      {mayInvite || loose === null ? null : (
        <p className="text-sm">
          <Refusal>{loose}</Refusal>
        </p>
      )}
      {why === null || isBehind ? null : <Unread why={why} />}
      {isAsking ? <SettingWords names={LIST_WORDS} /> : null}
      {isAsking || (rows.length === 0 && !mayInvite) ? null : (
        <section
          aria-label="Who may use this hub"
          className="outline-none"
          ref={list}
          tabIndex={-1}
          {...still}
        >
          <SettingCard
            note={isBehind ? <Behind why={why}>{note}</Behind> : note}
          >
            {mayInvite ? (
              <InviteForm
                invites={invited}
                links={links}
                onEdit={() => {
                  setSaid(null);
                }}
                onMade={keepUncopied}
                onSettled={settle}
                refusal={loose}
              />
            ) : null}
            <InviteRows
              invites={invited}
              links={links}
              onMade={keepUncopied}
              onSettled={settle}
              said={said}
              uncopied={uncopied}
            />
            {rows.map((person) => (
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
