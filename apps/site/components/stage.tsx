import type { ReactNode } from "react";

import { Chip, Monogram, Press, Tick, Turns, Working } from "@/components/hub";
import {
  ArrowIcon,
  CopyIcon,
  Mark,
  Outline,
  PlayIcon,
} from "@/components/icons";
import { AREAS, DEPLOY_STEPS, JOIN } from "@/lib/content";
import { BEATS, RESTING, during } from "@/lib/story";
import type { Beat } from "@/lib/story";

const HELD = {
  Machines: { from: "naming", to: "joined" },
  Projects: { from: "repo", to: "menu" },
} as const;

const isHeld = (label: string): label is keyof typeof HELD =>
  Object.hasOwn(HELD, label);

const Sidebar = () => (
  <div className="hidden w-52 shrink-0 flex-col gap-4 p-3 xl:flex">
    <span className="flex h-8 items-center gap-2 px-2 text-sm font-semibold">
      <Mark className="size-[18px]" />
      devbox
    </span>
    {AREAS.map(({ areas, title }) => (
      <div className="flex flex-col" key={title ?? "first"}>
        {title === null ? null : (
          <span className="text-muted px-2 pb-1 text-xs">{title}</span>
        )}
        {areas.map(({ icon, label }) => (
          <span
            className="text-muted relative flex h-7 items-center gap-2 px-2 text-sm font-medium"
            key={label}
          >
            {isHeld(label) ? (
              <span
                className="bg-fg/8 rounded-chip absolute inset-0"
                {...during(HELD[label].from, HELD[label].to)}
              />
            ) : null}
            <Outline className="relative size-3.5 shrink-0" name={icon} />
            <span className="relative">{label}</span>
          </span>
        ))}
      </div>
    ))}
  </div>
);

const CRUMBS = [
  { from: "naming", names: ["Machines", "New machine"], to: "joined" },
  { from: "repo", names: ["Projects", "New project"], to: "read" },
  { from: "build", names: ["Projects", "shop"], to: "menu" },
] as const;

const MENU = [
  {
    about: "A repo or an image to deploy",
    icon: "projects",
    label: "New project",
  },
  {
    about: "PostgreSQL on one of your machines",
    icon: "database",
    label: "New database",
  },
  {
    about: "A server, a computer, or a new one",
    icon: "machines",
    label: "New machine",
    target: "new-machine",
  },
] as const;

const TopBar = () => (
  <div className="border-line wide:px-4 wide:h-12 relative z-10 flex h-14 shrink-0 items-center border-b px-3">
    <span className="grid flex-1 text-sm *:col-start-1 *:row-start-1">
      {CRUMBS.map(({ from, names: [area, page], to }) => (
        <span
          className="flex items-center gap-2"
          key={page}
          {...during(from, to)}
        >
          <Mark className="text-muted size-4 max-[22rem]:hidden" />
          <ArrowIcon className="text-muted size-3 max-[22rem]:hidden" />
          <span className="text-muted">{area}</span>
          <ArrowIcon className="text-muted size-3" />
          <span className="font-medium">{page}</span>
        </span>
      ))}
    </span>
    <Press target="new">+ New</Press>
    <div
      className="bg-page border-line rounded-panel wide:right-4 wide:top-12 absolute top-14 right-3 w-72 border p-1"
      {...during("menu")}
    >
      {MENU.map(({ about, icon, label, ...rest }) => (
        <span
          className="rounded-chip data-pressed:bg-fg/8 flex gap-3 px-3 py-2 text-sm"
          data-target={"target" in rest ? rest.target : undefined}
          key={label}
        >
          <Outline className="text-muted h-5 w-4 shrink-0" name={icon} />
          <span>
            {label}
            <span className="text-muted block text-xs">{about}</span>
          </span>
        </span>
      ))}
    </div>
  </div>
);

interface ScreenProps {
  children: ReactNode;
  from: Beat;
  to: Beat;
}

const Screen = ({ children, from, to }: ScreenProps) => (
  <div
    className="wide:max-w-[600px] wide:gap-6 wide:p-6 absolute inset-0 flex flex-col gap-4 p-3 text-sm xl:max-w-[576px]"
    {...during(from, to)}
  >
    {children}
  </div>
);

const CARD = "border-line rounded-panel border";

const FOOT = "border-line flex items-center justify-between gap-4 border-t p-3";

const FIELD =
  "border-line flex h-9 items-center rounded-lg border px-3 font-mono text-xs";

const WAYS = [
  {
    about: "Runs projects and databases.",
    icon: "machines",
    label: "A server I have",
  },
  {
    about: "Gets your agents, apps and tools.",
    icon: "keyboard",
    label: "A machine I code on",
  },
  {
    about: "From one file, or a hosted box.",
    icon: "globe",
    label: "Make one at a provider",
  },
] as const;

const Ways = () => (
  <div className="wide:grid hidden grid-cols-3 gap-2">
    {WAYS.map(({ about, icon, label }, index) => (
      <span
        className={`rounded-panel flex flex-col gap-1 border p-2 ${index === 0 ? "border-muted bg-fg/5" : "border-line text-muted"}`}
        key={label}
      >
        <Outline className="mb-1 size-4" name={icon} />
        <span className="font-medium whitespace-nowrap">{label}</span>
        <span className="text-muted text-xs">{about}</span>
      </span>
    ))}
  </div>
);

const NewMachine = () => (
  <Screen from="naming" to="joined">
    <Ways />
    <div className="grid items-start *:col-start-1 *:row-start-1">
      <div className={CARD} {...during("naming", "running")}>
        <div className="flex flex-col gap-1 p-4">
          <span className="text-muted">Name</span>
          <span className={FIELD}>
            <span {...during("naming", "joined")}>
              <span className="types block w-fit [--letters:6]">edge-9</span>
            </span>
          </span>
          <span className="text-muted text-xs">
            It needs Linux with systemd, sudo, curl, git and Docker.
          </span>
          <div className="grows" {...during("minted", "joined")}>
            <div className="flex min-h-0 flex-col gap-2 overflow-hidden">
              <span className="pt-2">Run this on edge-9:</span>
              <span className={`${FIELD} justify-between gap-3`}>
                <span className="truncate">{JOIN}</span>
                <CopyIcon className="text-muted size-4 shrink-0" />
              </span>
              <span className="flex items-center gap-2 pt-2">
                <Working />
                Waiting for edge-9 to connect. Keep this open.
              </span>
            </div>
          </div>
        </div>
        <div className={`${FOOT} will-change-transform`}>
          <Turns
            className="text-muted pl-1 text-xs"
            turns={[
              ["Its code works once, for ten minutes.", "naming", "naming"],
              ["One use · works for 9:58 more", "minted", "running"],
            ]}
          />
          <Press look="primary" target="make">
            <Turns
              className="text-center"
              turns={[
                ["Make the command", "naming", "naming"],
                ["Copy command", "minted", "running"],
              ]}
            />
          </Press>
        </div>
      </div>
      <div className={CARD} {...during("joined")}>
        <span className="flex items-center gap-2 p-4">
          <span className="bg-fg text-page grid size-4 place-items-center rounded-full">
            <Tick />
          </span>
          edge-9 is connected
        </span>
        <div className={`${FOOT} justify-end`}>
          <Press className="max-wide:flex-1">Add another</Press>
          <Press
            className="max-wide:flex-1"
            look="primary"
            target="new-project"
          >
            New project
          </Press>
        </div>
      </div>
    </div>
  </Screen>
);

const READ = [
  ["Branch", "main"],
  ["Port", "8080"],
  ["Machine", "edge-9"],
] as const;

const DOMAIN = "shop.example.com";

const NewProject = () => (
  <Screen from="repo" to="read">
    <div className="flex flex-col gap-1">
      <span className="text-muted">Repo</span>
      <span className={FIELD}>https://github.com/example/shop</span>
      <span className="text-muted text-xs" {...during("read")}>
        Builds with the Dockerfile at its root.
      </span>
    </div>
    <div className="wide:gap-6 flex flex-col gap-4" {...during("read")}>
      <div className="flex flex-col gap-1">
        <span className="text-muted">Domain</span>
        <span className={FIELD}>
          <span {...during("read")}>
            <span className="types block w-fit [--letters:16]">{DOMAIN}</span>
          </span>
        </span>
      </div>
      <div className={`${CARD} divide-line divide-y`}>
        {READ.map(([name, value]) => (
          <span
            className="wide:not-last:flex flex h-10 items-center gap-4 px-4 not-last:hidden"
            key={name}
          >
            <span className="text-muted w-16">{name}</span>
            <span className="font-mono text-xs">{value}</span>
            <span className="text-muted ml-auto">Change</span>
          </span>
        ))}
      </div>
      <Press className="self-end" look="primary" target="deploy">
        Deploy
      </Press>
    </div>
  </Screen>
);

const Steps = () => (
  <div className={`${CARD} wide:p-4 flex flex-col gap-4 p-3`}>
    <div className="wide:gap-3 grid grid-cols-5 gap-2">
      {DEPLOY_STEPS.map(({ beat, name }, index) => {
        const after = DEPLOY_STEPS[index + 1]?.beat ?? "live";

        return (
          <span className="wide:gap-1 flex flex-col gap-2" key={name}>
            <span className="bg-line mb-1 block h-0.5 overflow-hidden rounded-full">
              <span
                className="fills bg-fg block h-full rounded-full"
                {...during(beat, "menu")}
              />
            </span>
            <span className="wide:text-sm text-xs font-medium">{name}</span>
            <span className="text-muted wide:grid hidden *:col-start-1 *:row-start-1">
              {index === 0 ? null : (
                <span {...during("build", DEPLOY_STEPS[index - 1]?.beat)}>
                  Waiting
                </span>
              )}
              <span {...during(beat)}>Now</span>
              <span
                className="flex items-center gap-1"
                {...during(after, "menu")}
              >
                <Tick />
                Done
              </span>
            </span>
          </span>
        );
      })}
    </div>
    <Turns
      turns={[
        [
          "Visitors get nothing yet. This is the first release.",
          "build",
          "check",
        ],
        ["Visitors are moving to release 1 now.", "switch", "switch"],
        [
          "Visitors get release 1 now. It is still being checked.",
          "settle",
          "settle",
        ],
      ]}
    />
  </div>
);

const TABS = ["Overview", "Releases", "Logs", "Data", "Settings"] as const;

const Titled = ({
  children,
  title,
}: {
  children: ReactNode;
  title: ReactNode;
}) => (
  <div className="wide:gap-3 flex flex-col gap-2">
    <span className="font-medium">{title}</span>
    {children}
  </div>
);

const Newest = () => (
  <div className={`${CARD} flex h-12 items-center gap-3 px-4`}>
    <span className="tabular-nums">Release 1</span>
    <span className="text-muted font-mono text-xs">9f3c1e7</span>
    <Chip>Live</Chip>
    <span className="text-muted ml-auto text-xs">you, now</span>
  </div>
);

const Project = () => (
  <Screen from="build" to="menu">
    <div className="flex flex-col gap-1">
      <span className="flex items-center gap-3">
        <Monogram name="shop" />
        <span className="font-heading wide:text-2xl text-lg">shop</span>
        <span className="grid items-center justify-items-start *:col-start-1 *:row-start-1">
          <span {...during("live", "menu")}>
            <Chip>Live</Chip>
          </span>
          <span {...during("build", "settle")}>
            <Chip>
              <Working />
              Deploying
            </Chip>
          </span>
        </span>
      </span>
      <span className="text-muted truncate">
        On edge-9, from github.com/example/shop, main
      </span>
    </div>
    <div className="border-line wide:flex -mt-2 -ml-6 hidden w-[60rem] gap-1 border-b px-4 pb-3">
      {TABS.map((tab, index) => (
        <span
          className={`rounded-full px-3 py-1 ${index === 0 ? "bg-fg/8" : "text-muted"}`}
          key={tab}
        >
          {tab}
        </span>
      ))}
    </div>
    <Titled title="What visitors get">
      <div className={CARD}>
        <div className="grid p-4 *:col-start-1 *:row-start-1">
          <div {...during("build", "switch")}>
            <span className="block text-lg">Nothing yet</span>
            <span className="text-muted">No release is live.</span>
          </div>
          <div {...during("settle", "menu")}>
            <span className="block text-lg tabular-nums">Release 1</span>
            <span className="text-muted">Asked for by you, now</span>
          </div>
        </div>
      </div>
    </Titled>
    <div className="grid items-start *:col-start-1 *:row-start-1">
      <div {...during("build", "settle")}>
        <Titled title="Deploying release 1">
          <Steps />
        </Titled>
      </div>
      <div {...during("live", "menu")}>
        <Titled title="Newest releases">
          <Newest />
        </Titled>
        <span className="mt-4 flex xl:hidden">
          <span className="text-muted w-20">Domains</span>
          {DOMAIN}
        </span>
      </div>
    </div>
  </Screen>
);

const FACTS = [
  ["Runs on", "edge-9"],
  ["Repo", "github.com/example/shop"],
  ["Domains", DOMAIN],
] as const;

const Facts = () => (
  <div
    className="absolute top-44 right-0 hidden w-72 flex-col gap-3 text-sm xl:flex"
    {...during("build", "menu")}
  >
    {FACTS.map(([name, value]) => (
      <span className="flex" key={name}>
        <span className="text-muted w-20">{name}</span>
        {value}
      </span>
    ))}
  </div>
);

const Window = () => (
  <div
    className="bg-page border-line rounded-panel wide:right-14 wide:-bottom-px wide:rounded-b-none wide:mask-b-from-80% absolute inset-x-0 top-0 bottom-36 flex overflow-hidden border"
    data-window
  >
    <Sidebar />
    <div className="bg-surface border-line relative flex min-w-0 flex-1 flex-col xl:mt-2 xl:mr-2 xl:-mb-px xl:rounded-t-xl xl:border">
      <TopBar />
      <div className="relative flex-1">
        <NewMachine />
        <NewProject />
        <Project />
        <Facts />
      </div>
    </div>
  </div>
);

const Terminal = () => (
  <div
    className="bg-page border-line rounded-panel wide:right-0 wide:bottom-8 wide:left-auto wide:w-[348px] absolute inset-x-0 bottom-0 h-62 border font-mono text-xs leading-5"
    data-satellite
  >
    <div className="border-line text-muted flex h-11 items-center border-b px-4 font-sans">
      <span>Your server, edge-9</span>
    </div>
    <div className="p-4">
      <span className="text-muted">$ </span>
      <span className="[overflow-wrap:anywhere]" {...during("pasted", "menu")}>
        {JOIN}
      </span>
      <span className="mt-2 block" {...during("joined", "menu")}>
        {"> Success! … reporting this machine to https://hub.example.com"}
      </span>
    </div>
  </div>
);

const Cursor = () => (
  <span className="absolute top-0 left-0 z-20" data-cursor>
    <span className="wide:hidden bg-muted/40 border-muted absolute -top-3 -left-3 block size-6 rounded-full border" />
    <svg
      aria-hidden="true"
      className="wide:block hidden size-5"
      viewBox="0 0 20 20"
    >
      <path
        className="fill-fg stroke-page"
        d="M3 2.5v13.2l3.9-3.3 2.6 5.1 2.7-1.3-2.5-4.9h4.9z"
        strokeLinejoin="round"
        strokeWidth="1.25"
      />
    </svg>
  </span>
);

/**
 * The hub's page with a server's terminal in front of it, drawn in code: one command joins the
 * server, and a project goes live on it. It is a picture, so the hero says in words what it shows.
 */
export const Stage = () => (
  <div data-picture>
    <div
      aria-hidden="true"
      className="wide:h-[620px] relative h-[660px] overflow-hidden"
      data-beat={BEATS[RESTING].name}
      data-mock
      data-stage
    >
      <Window />
      <Terminal />
      <Cursor />
    </div>
    <div className="flex h-11 justify-end">
      <button
        aria-label="Pause the picture"
        className="group text-muted hover:text-fg grid size-11 place-items-center rounded-full transition-colors duration-200"
        data-play
        hidden
        type="button"
      >
        <PlayIcon className="size-3.5" />
      </button>
    </div>
  </div>
);
