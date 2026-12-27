"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import {
  ACTION,
  Badge,
  Choice,
  COLUMN,
  EmptyCard,
  PILL,
} from "@/components/frame";
import { LinkOutIcon, Outline } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Refresh } from "@/components/pages";
import { Setting, SettingCard, SettingWords } from "@/components/setting";
import { PersonMark } from "@/components/sidebar";
import { Keys } from "@/components/tip";
import type { SignedIn } from "@/lib/auth";
import { chordTo, NEW_KEY } from "@/lib/chords";
import { howToSet, requestHubSettings } from "@/lib/hub-settings";
import type { HubSettings, SettingsAnswer } from "@/lib/hub-settings";
import { DOCS } from "@/lib/integrations";
import { areasFor } from "@/lib/nav";
import { hrefOf, SETTINGS_LABEL } from "@/lib/route";
import type { Route, SettingsSection } from "@/lib/route";
import type { Offers } from "@/lib/search";
import { SETTINGS_ABOUT } from "@/lib/settings";
import { markSignedOut } from "@/lib/store";
import {
  sidePreference,
  themePreference,
  THEMES,
  toggleSide,
} from "@/lib/view";

interface ProfileProps {
  onSignOut: () => void;
  /** The GitHub user the page is signed in as, or null when the hub does not say. */
  user: SignedIn | null;
}

const Profile = ({ onSignOut, user }: ProfileProps) => (
  <SettingCard note="Your name and picture come from GitHub, and change there.">
    <Setting
      about={user === null ? "The hub did not say who." : user.login}
      mark={<PersonMark user={user} />}
      name={user === null ? "Signed in" : user.name || user.login}
    >
      {user === null ? null : `GitHub id ${user.id}`}
    </Setting>
    <Setting
      about="A sign-in lasts 7 days, and signing out ends it in this browser only."
      name="This browser"
    >
      <button className={ACTION} onClick={onSignOut} type="button">
        Sign out
      </button>
    </Setting>
  </SettingCard>
);

const SIDES = [
  { key: "shown", label: "Shown" },
  { key: "folded", label: "Folded" },
] as const;

const Appearance = () => {
  const theme = useSyncExternalStore(
    themePreference.subscribe,
    themePreference.get,
    themePreference.getServer
  );

  const side = useSyncExternalStore(
    sidePreference.subscribe,
    sidePreference.get,
    sidePreference.getServer
  );

  return (
    <SettingCard note="Kept in this browser, so another device has its own.">
      <Setting about="System follows what this device is set to." name="Theme">
        <Choice
          label="Theme"
          onChoose={(chosen) => {
            themePreference.choose(chosen);
          }}
          options={THEMES}
          value={theme}
        />
      </Setting>
      <Setting
        about="Folded, it comes back over the page while the pointer rests on the left edge."
        name="Sidebar"
        wideOnly
      >
        <Choice
          label="Sidebar"
          onChoose={(chosen) => {
            if (chosen !== side) {
              toggleSide();
            }
          }}
          options={SIDES}
          value={side}
        />
      </Setting>
    </SettingCard>
  );
};

const PROVISION = {
  label: "New machine",
  to: { kind: "provision" },
} satisfies { label: string; to: Route };

const pagesWithKeys = (offers: Offers) =>
  [
    ...areasFor(offers).flatMap(({ areas }) => areas),
    ...(offers.has("provision") ? [PROVISION] : []),
  ].flatMap(({ label, to }) => {
    const keys = chordTo(to);

    return keys === null ? [] : [{ keys, label }];
  });

interface ShortcutsProps {
  offers: Offers;
  /** The keys that open search on this system, such as `⌘K`. */
  search: string;
}

const Pressed = ({ children }: PropsWithChildren) => (
  <span className="flex items-center gap-1 text-xs">{children}</span>
);

const Shortcuts = ({ offers, search }: ShortcutsProps) => (
  <>
    <SettingCard>
      <Setting about="Machines, projects and pages." name="Search">
        <Pressed>
          <Keys keys={[search]} /> or <Keys keys={["/"]} />
        </Pressed>
      </Setting>
      {offers.has("add-machine") ? (
        <Setting about="A machine or a project." name="New">
          <Pressed>
            <Keys keys={[NEW_KEY.toUpperCase()]} />
          </Pressed>
        </Setting>
      ) : null}
      <Setting about="With a mouse, on a wide window." name="Fold the sidebar">
        <Pressed>
          <Keys keys={["["]} />
        </Pressed>
      </Setting>
      <Setting
        about="While one of its rows has focus."
        name="Move in the sidebar"
      >
        <Pressed>
          <Keys keys={["↑"]} /> <Keys keys={["↓"]} />
        </Pressed>
      </Setting>
    </SettingCard>
    <section aria-labelledby="go-to">
      <h2 className="text-muted mb-2 text-sm" id="go-to">
        Go to a page
      </h2>
      <SettingCard>
        {pagesWithKeys(offers).map(({ keys, label }) => (
          <li
            className="flex min-h-11 items-center justify-between gap-4 px-4 text-sm"
            key={label}
          >
            {label}
            <Pressed>
              <Keys keys={keys} />
            </Pressed>
          </li>
        ))}
      </SettingCard>
    </section>
  </>
);

const Docs = ({ children, page }: { children: string; page: string }) => (
  <a
    className={TEXT_LINK}
    href={`${DOCS}/${page}`}
    rel="noreferrer"
    target="_blank"
  >
    {children}
  </a>
);

const Problems = ({ said }: { said: readonly string[] }) =>
  said.length === 0 ? null : (
    <ul className="flex flex-col gap-2">
      {said.map((problem) => (
        <li
          className="edge rounded-panel flex items-start gap-3 px-4 py-3 text-sm wrap-anywhere [--fill:var(--hover)]"
          key={problem}
        >
          <SeverityMark severity="warning" />
          {`${problem}.`}
        </li>
      ))}
    </ul>
  );

interface HubPartProps {
  settings: HubSettings;
  user: SignedIn | null;
}

const RUNS_ON = {
  cloudflare: "Cloudflare Workers",
  machine: "One of your machines",
} satisfies Record<HubSettings["runsOn"], string>;

const General = ({ settings: { address, runsOn } }: HubPartProps) => (
  <SettingCard
    note={
      <>
        <Docs page="hub.md">The docs</Docs> say how to change each one.
      </>
    }
  >
    <Setting
      about="Where people and GitHub open this page, as HUB_URL says."
      name="Address"
    >
      {address ?? "Not set"}
    </Setting>
    <Setting
      about={
        runsOn === "cloudflare"
          ? "It reaches every machine that joined it, and can deploy projects."
          : "It reaches the machines on its tailnet, and deploys no projects."
      }
      name="Runs on"
    >
      {RUNS_ON[runsOn]}
    </Setting>
  </SettingCard>
);

const People = ({ settings: { people, runsOn }, user }: HubPartProps) => {
  const others = people.filter((id) => id !== user?.id);

  return (
    <>
      <SettingCard
        note={
          <>
            {howToSet(runsOn, "HUB_GITHUB_USERS")}{" "}
            <Docs page="hub.md#sign-in-with-github">Find an account’s id</Docs>
          </>
        }
      >
        {user === null ? null : (
          <Setting
            about={user.login}
            mark={<PersonMark user={user} />}
            name={
              <span className="flex items-center gap-2">
                {user.name || user.login}
                <Badge>You</Badge>
              </span>
            }
          >
            {`GitHub id ${user.id}`}
          </Setting>
        )}
        {others.map((id) => (
          <Setting
            key={id}
            mark={
              <span className="edge text-muted grid size-7 shrink-0 place-items-center rounded-full">
                <Outline className="size-4" name="user" />
              </span>
            }
            name={`GitHub id ${id}`}
          />
        ))}
      </SettingCard>
      <p className="text-muted text-sm">
        Everyone here can do everything this page does. An account that is not
        on the list cannot sign in.
      </p>
    </>
  );
};

const AgentAccess = ({
  settings: { problems, runsOn, tokens },
}: HubPartProps) => (
  <>
    <Problems said={problems.tokens} />
    <SettingCard note={howToSet(runsOn, "HUB_READ_TOKEN or HUB_DEPLOY_TOKEN")}>
      <Setting
        about="Lets an agent read machines, projects and logs, and change nothing."
        name="Read token"
      >
        {tokens.read ? "Set" : "Not set"}
      </Setting>
      <Setting
        about="Lets it also deploy a project you set up, and roll it back."
        name="Deploy token"
      >
        {tokens.deploy ? "Set" : "Not set"}
      </Setting>
    </SettingCard>
    <div>
      <PageLink
        className={PILL}
        href={hrefOf({ integration: "mcp", kind: "integrations" })}
      >
        Connect an agent
      </PageLink>
    </div>
  </>
);

const Notices = ({ settings: { notices, problems, runsOn } }: HubPartProps) => (
  <>
    <Problems said={problems.notices} />
    {notices === null ? (
      <EmptyCard>
        The hub sends no notices. {howToSet(runsOn, "DEVBOX_HUB_NOTIFY")}
      </EmptyCard>
    ) : (
      <SettingCard note={howToSet(runsOn, "DEVBOX_HUB_NOTIFY")}>
        <Setting
          about="Hears when a machine goes offline, runs short of room, or a project goes down."
          name="Webhook"
        >
          {notices.host}
        </Setting>
        <Setting
          about="So its receiver can tell that a notice came from this hub."
          name="Signed"
        >
          {notices.signed ? "Yes" : "No"}
        </Setting>
        <Setting
          about="When a program in a Rex terminal waits for you or fails."
          name="Programs"
        >
          {notices.programs ? "On" : "Off"}
        </Setting>
      </SettingCard>
    )}
    <div>
      <a
        className={PILL}
        href={`${DOCS}/notices.md`}
        rel="noreferrer"
        target="_blank"
      >
        What it sends
        <LinkOutIcon />
      </a>
    </div>
  </>
);

const HUB_PARTS = {
  agents: AgentAccess,
  general: General,
  notices: Notices,
  people: People,
} satisfies Partial<
  Record<SettingsSection, (props: HubPartProps) => ReactNode>
>;

type HubSection = keyof typeof HUB_PARTS;

const isHubSection = (section: SettingsSection): section is HubSection =>
  Object.hasOwn(HUB_PARTS, section);

const HUB_ROWS = [7, 11, 9];

interface HubOwnProps {
  section: HubSection;
  user: SignedIn | null;
}

type Said = Awaited<ReturnType<typeof requestHubSettings>>;

const take = (said: Said, onAnswer: (answer: SettingsAnswer) => void) => {
  if (said.kind === "signed-out") {
    markSignedOut();
  } else {
    onAnswer(said);
  }
};

const useHubSettings = () => {
  const [answer, setAnswer] = useState<SettingsAnswer>({ kind: "asked" });

  useEffect(() => {
    let current = true;

    const ask = async () => {
      const said = await requestHubSettings();

      if (current) {
        take(said, setAnswer);
      }
    };

    void ask();

    return () => {
      current = false;
    };
  }, []);

  return {
    answer,
    askAgain: async () => {
      take(await requestHubSettings(), setAnswer);
    },
  };
};

const HubOwn = ({ section, user }: HubOwnProps) => {
  const { answer, askAgain } = useHubSettings();

  if (answer.kind === "asked") {
    return <SettingWords names={HUB_ROWS} />;
  }

  if (answer.kind === "failed") {
    return (
      <div className="flex flex-col items-start gap-3" role="alert">
        <p className="text-muted text-sm">
          The hub did not say how it is set up.
        </p>
        <Refresh label="Try again" onRefresh={askAgain} />
      </div>
    );
  }

  const Part = HUB_PARTS[section];

  return <Part settings={answer.settings} user={user} />;
};

interface SettingsProps extends ProfileProps, ShortcutsProps {
  section: SettingsSection;
}

const OWN_PARTS = {
  appearance: () => <Appearance />,
  profile: (props) => <Profile {...props} />,
  shortcuts: (props) => <Shortcuts {...props} />,
} satisfies Record<
  Exclude<SettingsSection, HubSection>,
  (props: SettingsProps) => ReactNode
>;

/**
 * One part of Settings under its name. What is the person's own is kept in this browser and changes
 * here. How the hub is set up is only shown, with where to change it, since that is in the hub's own
 * environment.
 */
export const Settings = (props: SettingsProps) => {
  const { section, user } = props;

  return (
    <div className={`${COLUMN} gap-6 pt-8`}>
      <header>
        <h1 className="font-heading text-lg">{SETTINGS_LABEL[section]}</h1>
        <p className="text-muted text-sm">{SETTINGS_ABOUT[section]}</p>
      </header>
      {isHubSection(section) ? (
        <HubOwn section={section} user={user} />
      ) : (
        OWN_PARTS[section](props)
      )}
    </div>
  );
};
