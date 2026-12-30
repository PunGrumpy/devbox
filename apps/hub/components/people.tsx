"use client";

import { useId, useRef, useState, useSyncExternalStore } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { AllowList, Requests } from "@/components/access";
import { Ask, useAnchor, useFocusNext } from "@/components/actions";
import { SMALL_ACTION, Badge, BusyLabel } from "@/components/frame";
import { Outline } from "@/components/icons";
import { InviteForm, InviteRow } from "@/components/invites";
import type { Copying } from "@/components/invites";
import { Refusal } from "@/components/mark";
import { Refresh } from "@/components/pages";
import { RoleNote } from "@/components/role";
import { Select } from "@/components/select";
import { Setting, SettingCard, SettingWords } from "@/components/setting";
import {
  FEW_SETTINGS,
  ShowAllRow,
  useFirstRows,
  useIsNew,
} from "@/components/show-all";
import { PersonMark } from "@/components/sidebar";
import { useStillRows } from "@/components/still-rows";
import { SMALL_SELECT } from "@/components/tab-parts";
import { aboutAllowed, aboutWaiting, ALLOW_FORM, DOOR } from "@/lib/access";
import { accessStore } from "@/lib/access-store";
import type { SignedIn } from "@/lib/auth";
import { ranOut } from "@/lib/invites";
import type { Invite } from "@/lib/invites";
import { invitesStore } from "@/lib/invites-store";
import { linkOf, madeInvitesStore } from "@/lib/made-invites";
import type { MadeLink } from "@/lib/made-invites";
import { meStore } from "@/lib/me-store";
import { useMay } from "@/lib/my-role";
import type { OpOutcome } from "@/lib/ops";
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

const INVITE_FORM = "invite";

const KEPT: ReadonlySet<string> = new Set([ALLOW_FORM, DOOR, INVITE_FORM]);

type Outcome = OpOutcome<unknown>;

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
        className={SMALL_SELECT}
        disabled={sending}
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
        className={SMALL_ACTION}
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
  refusal: string | undefined;
  you: SignedIn | null;
}

const PersonRow = ({ onSettled, person, refusal, you }: PersonRowProps) => {
  const mayChange = useMay();
  const about = aboutOf(person, you);

  return (
    <Setting
      about={
        <>
          {about}
          {refusal === undefined ? null : (
            <span className="mt-1 block">
              <Refusal>{refusal}</Refusal>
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
  /** What the foot of the allow list says. */
  accessNote?: ReactNode;
  note: ReactNode;
  user: SignedIn | null;
}

const refreshLists = async () => {
  await Promise.all([
    peopleStore.refresh(),
    invitesStore.refresh(),
    accessStore.refresh(),
  ]);
};

const subscribeNothing = () => () => null;

const useInvites = (mayInvite: boolean) =>
  useSyncExternalStore(
    mayInvite ? invitesStore.subscribe : subscribeNothing,
    invitesStore.getState,
    invitesStore.getServerState
  );

const useAccess = (mayRead: boolean) =>
  useSyncExternalStore(
    mayRead ? accessStore.subscribe : subscribeNothing,
    accessStore.getState,
    accessStore.getServerState
  );

const useMadeInvites = () =>
  useSyncExternalStore(
    madeInvitesStore.subscribe,
    madeInvitesStore.getState,
    madeInvitesStore.getServerState
  );

const aboutInvite = ({ id }: Pick<Invite, "id">) => `invite ${id}`;

interface RowsProps {
  isNew: (id: string) => boolean;
  list: string;
  onSettled: (outcome: Outcome, about: string) => Promise<void>;
  refused: Refused;
}

interface InviteRowsProps extends RowsProps {
  invites: readonly Invite[];
  links: readonly MadeLink[];
  onMade: (made: Copying) => void;
  uncopied: string | null;
}

const InviteRows = ({
  invites,
  isNew,
  links,
  list,
  onMade,
  onSettled,
  refused,
  uncopied,
}: InviteRowsProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);

  const madeOf = (invite: Invite) =>
    ranOut(invite, now) ? null : linkOf(invite, links);

  const { shown, toggle } = useFirstRows(invites.toReversed(), {
    few: FEW_SETTINGS,
    isKept: (invite) =>
      isNew(invite.id) ||
      madeOf(invite) !== null ||
      refused.has(aboutInvite(invite)),
  });

  return (
    <>
      {shown.map((invite) => {
        const about = aboutInvite(invite);

        return (
          <InviteRow
            invite={invite}
            isUncopied={uncopied === invite.id}
            key={about}
            made={madeOf(invite)}
            now={now}
            onMade={onMade}
            onSettled={async (outcome) => {
              await onSettled(outcome, about);
            }}
            refusal={refused.get(about) ?? null}
          />
        );
      })}
      <ShowAllRow list={list} toggle={toggle} what="invites" />
    </>
  );
};

interface PersonRowsProps extends RowsProps {
  people: readonly Person[];
  user: SignedIn | null;
}

const PersonRows = ({
  isNew,
  list,
  onSettled,
  people,
  refused,
  user,
}: PersonRowsProps) => {
  const { shown, toggle } = useFirstRows(people, {
    few: FEW_SETTINGS,
    isKept: ({ id }) => isNew(id) || refused.has(id),
  });

  return (
    <>
      {shown.map((person) => (
        <PersonRow
          key={person.id}
          onSettled={onSettled}
          person={person}
          refusal={refused.get(person.id)}
          you={person.id === user?.id ? user : null}
        />
      ))}
      <ShowAllRow list={list} toggle={toggle} what="people" />
    </>
  );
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

const STORES = [peopleStore, invitesStore, accessStore];

const aboutsNow = () => [
  ...(peopleStore.getState().rows ?? []).map(({ id }) => id),
  ...(invitesStore.getState().rows ?? []).map(aboutInvite),
  ...(accessStore.getState().rows?.requests ?? []).map(aboutWaiting),
  ...(accessStore.getState().rows?.allowed ?? []).map(aboutAllowed),
];

type Refused = ReadonlyMap<string, string>;

const partOf = (about: string) => {
  if (about.startsWith("request ")) {
    return "requests";
  }

  return about === DOOR || about.startsWith("allow") ? "access" : "people";
};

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

const useLists = (mayInvite: boolean) => {
  const people = useSyncExternalStore(
    peopleStore.subscribe,
    peopleStore.getState,
    peopleStore.getServerState
  );

  const invites = useInvites(mayInvite);
  const access = useAccess(mayInvite);
  const links = useMadeInvites();
  const read = mayInvite ? [people, invites, access] : [people];

  return {
    links,
    access: mayInvite ? access.rows : null,
    invitesRead: mayInvite ? invites.rows : null,
    invited: mayInvite ? shownInvites(invites, links) : [],
    isAsking: read.some(({ rows, why }) => rows === null && why === null),
    people: people.rows,
    why: read.find(({ why }) => why !== null)?.why ?? null,
  };
};

type Lists = ReturnType<typeof useLists>;

const placedIn = ({ access, invited, people }: Lists) =>
  new Set([
    ...(people ?? []).map(({ id }) => id),
    ...invited.map(aboutInvite),
    ...(access === null ? [] : [DOOR]),
    ...(access?.requests ?? []).map(aboutWaiting),
    ...(access?.allowed ?? []).map(aboutAllowed),
  ]);

const looseIn = (refused: Refused, placed: ReadonlySet<string>) => {
  const loose = [...refused].filter(([about]) => !placed.has(about));

  const saidOf = (part: ReturnType<typeof partOf> | null) => {
    const said = new Set(
      loose.flatMap(([about, message]) =>
        part === null || partOf(about) === part ? [message] : []
      )
    );

    return said.size === 0 ? null : [...said].join(" ");
  };

  return {
    all: saidOf(null),
    ofAccess: saidOf("access"),
    ofPeople: saidOf("people"),
    ofRequests: saidOf("requests"),
  };
};

const LIST_WORDS = [7, 9, 8];

export const People = ({ accessNote, note, user }: PeopleProps) => {
  const mayChange = useMay();
  const mayInvite = mayChange("add-invite");
  const lists = useLists(mayInvite);
  const { access, invited, isAsking, links, why } = lists;
  const [refused, setRefused] = useState<Refused>(new Map());

  const [uncopied, setUncopied] = useState<string | null>(null);
  const list = useRef<HTMLElement>(null);
  const rowsId = useId();

  const isNewInvite = useIsNew(lists.invitesRead?.map(({ id }) => id) ?? null);
  const isNewPerson = useIsNew(lists.people?.map(({ id }) => id) ?? null);
  const still = useStillRows(list, STORES);

  const keepUncopied = ({ copied, id }: Copying) => {
    setUncopied(copied ? null : id);
  };

  const refuse = (about: string, message: string | null) => {
    setRefused((was) => {
      const others = [...was].filter(([key]) => key !== about);

      return new Map(message === null ? others : [...others, [about, message]]);
    });
  };

  const settle = async (outcome: Outcome, about: string) => {
    if (!outcome.ok && outcome.signedOut) {
      markSignedOut();

      return;
    }

    refuse(about, outcome.ok ? null : outcome.message);
    await Promise.all([refreshLists(), meStore.refresh()]);

    const mayStill = may(meStore.getState().user?.role, "change-role");

    if (!mayStill || !(KEPT.has(about) || aboutsNow().includes(about))) {
      catchFocus(list.current);
    }
  };

  const rows = lists.people ?? [];
  const isBehind = why !== null && lists.people !== null;
  const placed = placedIn(lists);
  const { all, ofAccess, ofPeople, ofRequests } = looseIn(refused, placed);
  const shownAlone = mayInvite ? ofRequests : all;

  const letGo = () => {
    setRefused(
      (was) => new Map([...was].filter(([about]) => placed.has(about)))
    );
  };

  return (
    <>
      {mayInvite ? null : (
        <RoleNote ask="add-invite" what="Letting people in" />
      )}
      {shownAlone === null ? null : (
        <p className="text-sm">
          <Refusal>{shownAlone}</Refusal>
        </p>
      )}
      {why === null || isBehind ? null : <Unread why={why} />}
      {isAsking ? <SettingWords names={LIST_WORDS} /> : null}
      {isAsking || (rows.length === 0 && !mayInvite) ? null : (
        <section
          aria-label="Who may use this hub"
          className="flex flex-col gap-6 outline-none"
          ref={list}
          tabIndex={-1}
          {...still}
        >
          {access === null ? null : (
            <Requests
              onAct={letGo}
              onSettled={settle}
              refused={refused}
              requests={access.requests}
            />
          )}
          <SettingCard
            id={rowsId}
            note={isBehind ? <Behind why={why}>{note}</Behind> : note}
          >
            {mayInvite ? (
              <InviteForm
                invites={invited}
                links={links}
                onEdit={letGo}
                onMade={keepUncopied}
                onSettled={async (outcome) => {
                  await settle(outcome, INVITE_FORM);
                }}
                refusal={ofPeople}
              />
            ) : null}
            <InviteRows
              invites={invited}
              isNew={isNewInvite}
              links={links}
              list={rowsId}
              onMade={keepUncopied}
              onSettled={settle}
              refused={refused}
              uncopied={uncopied}
            />
            <PersonRows
              isNew={isNewPerson}
              list={rowsId}
              onSettled={settle}
              people={rows}
              refused={refused}
              user={user}
            />
          </SettingCard>
          {access === null ? null : (
            <AllowList
              access={access}
              note={accessNote}
              onEdit={letGo}
              onSettled={settle}
              refusal={ofAccess}
              refused={refused}
              user={user}
            />
          )}
        </section>
      )}
    </>
  );
};
