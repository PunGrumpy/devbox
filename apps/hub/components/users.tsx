"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { Accounts } from "@/components/accounts";
import { RunOn } from "@/components/actions";
import { EmptyCard, Frame, TAP } from "@/components/frame";
import { ChevronIcon } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Select } from "@/components/select";
import { Setting, SettingCard } from "@/components/setting";
import { useRowKeys } from "@/components/sidebar";
import { When } from "@/components/when";
import { fleetAccounts } from "@/lib/accounts";
import { fadesDown, setFades } from "@/lib/fade";
import type { Machine } from "@/lib/machines";
import { hrefOf, router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { standingOf, usersView } from "@/lib/users";
import type { ListedUsers, MachineUser } from "@/lib/users";

const routeOf = (machine: string, { isOwn, name }: MachineUser) => {
  const route = {
    kind: "machine",
    name: machine,
    tab: "users",
  } satisfies Route;

  return isOwn ? route : ({ ...route, user: name } satisfies Route);
};

/** One user in the list, a name over what they are there. */
export const USER_ROW =
  "flex min-h-11 min-w-0 flex-col justify-center px-3 py-1 text-sm";

interface PickerProps {
  machine: string;
  view: ListedUsers;
}

const fadeEnds = (box: HTMLElement) => {
  setFades(box, fadesDown(box));
};

const UserList = ({ machine, view: { listed, picked } }: PickerProps) => {
  const nav = useRowKeys();
  const scroller = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = scroller.current;
    const row = box?.querySelector<HTMLElement>("[aria-current]") ?? null;

    if (box !== null && row !== null) {
      box.scrollTop = row.offsetTop - (box.clientHeight - row.offsetHeight) / 2;
    }
  }, []);

  useEffect(() => {
    const box = scroller.current;

    if (box === null) {
      return () => null;
    }

    const observer = new ResizeObserver(() => {
      fadeEnds(box);
    });

    for (const part of [box, box.firstElementChild]) {
      if (part !== null) {
        observer.observe(part);
      }
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <nav
      aria-label={`Users of ${machine}`}
      className="@max-2xl:hidden"
      ref={nav}
    >
      <div
        className="scroll-fade-y relative max-h-[calc(100dvh-var(--stuck,0px)-10rem)] overflow-y-auto overscroll-contain"
        onScroll={(event) => {
          fadeEnds(event.currentTarget);
        }}
        ref={scroller}
      >
        <div className="flex flex-col gap-px">
          {listed.map((user) => {
            const isPicked = user === picked;
            const standing = standingOf(user);

            return (
              <PageLink
                aria-current={isPicked ? "true" : undefined}
                className={`${USER_ROW} rounded-row aria-[current]:bg-fg/8 hover:bg-fg/4 -outline-offset-2`}
                href={hrefOf(routeOf(machine, user))}
                key={user.name}
                tabIndex={isPicked ? 0 : -1}
              >
                <Clipped>{user.name}</Clipped>
                {standing === null ? null : (
                  <span className="text-muted text-xs">{standing}</span>
                )}
              </PageLink>
            );
          })}
        </div>
      </div>
    </nav>
  );
};

const UserSelect = ({ machine, view: { listed, picked } }: PickerProps) => (
  <div className="@2xl:hidden">
    <Select
      className={`edge rounded-panel hover:bg-fg/4 data-open:bg-fg/4 flex min-h-11 w-full cursor-pointer flex-wrap items-center gap-x-3 px-4 py-2 text-left text-sm ${TAP}`}
      icon={
        <span className="text-muted ml-auto flex shrink-0 items-center gap-3 text-xs">
          {standingOf(picked)}
          <ChevronIcon className="size-3 rotate-180" />
        </span>
      }
      label="User"
      labelShown={false}
      onChoose={(next) => {
        const user = listed.find(({ name }) => name === next);

        if (user !== undefined) {
          router.navigate(routeOf(machine, user));
        }
      }}
      options={listed.map((user) => ({
        label: user.name,
        note: standingOf(user),
        value: user.name,
      }))}
      value={picked.name}
    />
  </div>
);

const Picker = ({ machine, view }: PickerProps) => (
  <div className="flex min-w-0 flex-col gap-2 @2xl:sticky @2xl:top-[calc(var(--stuck,0px)+0.5rem)] @2xl:self-start">
    <UserList machine={machine} view={view} />
    <UserSelect machine={machine} view={view} />
    {view.more === 0 ? null : (
      <p className="text-muted px-4 text-xs @2xl:px-3">{`${view.more} more are not listed.`}</p>
    )}
  </div>
);

type OwnUser = Extract<MachineUser, { isOwn: true }>;

const KeyRows = ({ keys }: Pick<OwnUser, "keys">) => {
  if (keys === undefined) {
    return (
      <Setting
        about="devbox cannot read ~/.ssh/authorized_keys"
        name="SSH keys"
      />
    );
  }

  return (
    <>
      {keys.listed.length === 0 && keys.more === 0 ? (
        <Setting about="~/.ssh/authorized_keys holds none" name="No SSH key" />
      ) : null}
      {keys.listed.map(({ comment, fingerprint, type }) => (
        <Setting
          about={<span className="font-mono wrap-anywhere">{fingerprint}</span>}
          key={fingerprint}
          name={comment ?? "SSH key"}
        >
          <span className="font-mono text-xs">{type}</span>
        </Setting>
      ))}
      {keys.more === 0 ? null : (
        <Setting
          about="In ~/.ssh/authorized_keys"
          name={`${keys.more} more ${keys.more === 1 ? "key" : "keys"}`}
        />
      )}
    </>
  );
};

interface AccessProps {
  children?: ReactNode;
  note?: string;
  now: number;
  user: MachineUser;
}

const Access = ({
  children,
  note,
  now,
  user: { admin, lastLogin, name },
}: AccessProps) => (
  <SettingCard note={note}>
    {admin ? (
      <Setting
        about={name === "root" ? undefined : "In a group that may use sudo"}
        name="Administrator"
      />
    ) : (
      <Setting
        about="A sudoers rule, which only root can read, may still allow it"
        name="In no group that may use sudo"
      />
    )}
    {lastLogin === undefined ? null : (
      <Setting name="Last login">
        <When at={lastLogin} now={now} />
      </Setting>
    )}
    {children}
  </SettingCard>
);

const Picked = ({
  now,
  view: { own, picked },
}: {
  now: number;
  view: ListedUsers;
}) =>
  picked.isOwn ? (
    <Frame title="Access">
      <Access now={now} user={picked}>
        <KeyRows keys={picked.keys} />
      </Access>
    </Frame>
  ) : (
    <Access
      note={`devbox runs as ${own.name}, not as ${picked.name}, so it cannot see their agents or keys.`}
      now={now}
      user={picked}
    />
  );

const Unlisted = ({ isMac, machine }: { isMac: boolean; machine: string }) => (
  <Frame title="Access">
    <EmptyCard>
      <p className="max-w-(--measure)">
        {isMac ? (
          `${machine} is a Mac, where devbox does not read who can log in.`
        ) : (
          <>
            {machine} runs an older devbox.{" "}
            <RunOn command="devbox update" name={machine} /> to see who can log
            in.
          </>
        )}
      </p>
    </EmptyCard>
  </Frame>
);

const OwnName = ({ name }: { name: string }) => (
  <div className="text-sm">
    <h2 className="font-heading wrap-anywhere">{name}</h2>
    <p className="text-muted text-xs">Runs devbox</p>
  </div>
);

/** The users of a machine beside the one that shows, or over it where there is no room. */
export const USER_COLUMNS = "@2xl:grid-cols-[11rem_minmax(0,1fr)]";

interface UsersTabProps extends PropsWithChildren {
  machine: Machine;
  now: number;
  /** The user the address names. */
  user: string | undefined;
}

/**
 * Who can log in to a machine, the user devbox runs as first, and what the hub can see of the one
 * picked. `children` is what is installed for the user devbox runs as. It stays in the page while
 * another user shows, so what was ticked is still there on the way back.
 */
export const UsersTab = ({ children, machine, now, user }: UsersTabProps) => {
  const view = usersView(machine, user);
  const accounts = fleetAccounts([machine], now);
  const listed = view.kind === "listed" ? view : null;
  const name = view.kind === "listed" ? view.own.name : view.name;
  const hasList = listed !== null && listed.listed.length + listed.more > 1;

  return (
    <div className="@container">
      <div className={`grid gap-6 ${hasList ? USER_COLUMNS : ""}`}>
        {hasList ? <Picker machine={machine.name} view={listed} /> : null}
        {hasList || name === null ? null : <OwnName name={name} />}
        <div className="flex min-w-0 flex-col gap-6">
          {listed === null || listed.unknown === null ? null : (
            <p className="text-fg max-w-(--measure) text-sm leading-normal wrap-anywhere">
              {`${machine.name} lists no user called “${listed.unknown}”, so this shows ${listed.picked.name}.`}
            </p>
          )}
          <div
            className="flex min-w-0 flex-col gap-6"
            hidden={listed?.picked.isOwn === false}
          >
            {accounts.length === 0 ? null : (
              <Accounts accounts={accounts} machines={[machine]} />
            )}
            {children}
          </div>
          {listed === null ? null : <Picked now={now} view={listed} />}
          {view.kind === "mac" || view.kind === "old" ? (
            <Unlisted isMac={view.kind === "mac"} machine={machine.name} />
          ) : null}
        </div>
      </div>
    </div>
  );
};
