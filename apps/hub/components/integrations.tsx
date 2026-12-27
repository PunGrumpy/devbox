"use client";

import { useSyncExternalStore } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { CloudflareCard, Tunnels } from "@/components/cloudflare";
import { Command } from "@/components/command";
import {
  CARD,
  Card,
  COLUMN,
  EmptyCard,
  INTEGRATION_ABOUT,
  INTEGRATION_ROW,
  INTEGRATION_WORDS,
  PILL,
  Section,
  UNDERLINED_LINK,
  WHOLE_LINK,
} from "@/components/frame";
import { useHubSettings } from "@/components/hub-settings";
import { LinkOutIcon } from "@/components/icons";
import { AccessCard, IntegrationTile } from "@/components/integration-parts";
import { useNoticePlaces } from "@/components/looks";
import { SeverityMark } from "@/components/mark";
import { McpCommand } from "@/components/mcp-command";
import { NoticePlaces } from "@/components/notice-places";
import { PageLink } from "@/components/page-link";
import { Refresh } from "@/components/pages";
import { PlaceWords, StandingsWords } from "@/components/skeleton-integrations";
import { agentTokensStore } from "@/lib/agent-tokens-store";
import type { HubSettings } from "@/lib/hub-settings";
import {
  HOSTED_BOXES,
  HOSTED_STANDINGS,
  INTEGRATIONS,
  isNoticeService,
  MCP_STEPS,
  standingsOf,
} from "@/lib/integrations";
import type { IntegrationId, Standing } from "@/lib/integrations";
import { ago } from "@/lib/machines";
import type { Cloudflare, Made, Snapshot } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import type { NoticePlace } from "@/lib/notice-places";
import { noticePlacesStore } from "@/lib/notice-places-store";
import type { Ask } from "@/lib/roles";
import { hrefOf } from "@/lib/route";
import { getNow, getServerNow, subscribe } from "@/lib/store";

const McpCard = () => (
  <Card className="gap-3">
    <p className="text-muted text-sm">{MCP_STEPS}</p>
    <McpCommand />
    <p className="text-muted text-sm">
      <PageLink
        className={UNDERLINED_LINK}
        href={hrefOf({ kind: "settings", section: "agents" })}
      >
        Agent access
      </PageLink>{" "}
      lists each agent’s token and what it may deploy.
    </p>
  </Card>
);

const HostedBox = ({ id }: { id: keyof typeof HOSTED_BOXES }) => (
  <Card className="gap-3">
    <p className="text-muted text-sm">{HOSTED_BOXES[id].steps}</p>
    <Command text={HOSTED_BOXES[id].command} />
  </Card>
);

const handleRetry = async () => {
  await noticePlacesStore.refresh();
};

const NotSaid = ({ why }: { why: string }) => (
  <div className="flex flex-col items-start gap-3" role="alert">
    <p className="text-muted text-sm">{why}</p>
    <Refresh label="Try again" onRefresh={handleRetry} />
  </div>
);

const Waiting = ({ children }: PropsWithChildren) => (
  <div aria-busy="true" className="flex flex-col gap-8" inert>
    {children}
  </div>
);

const WithoutPlaces = ({
  access,
  why,
}: {
  access: ReactNode;
  why: string | null;
}) =>
  why === null ? (
    <Waiting>
      <PlaceWords />
    </Waiting>
  ) : (
    <>
      <NotSaid why={why} />
      {access}
    </>
  );

export interface IntegrationPageProps {
  /** Whether the hub has what it takes to keep an address. */
  canSave?: boolean;
  cloudflare: Cloudflare | null;
  id: IntegrationId;
  /** Where the hub sends its notices, or null while it has not said. */
  places?: readonly NoticePlace[] | null;
  /** How the hub is set up, or null when it did not say. */
  settings?: HubSettings | null;
  /** What the hub made at Cloudflare and has not taken down. */
  tunnels?: readonly Made[];
  /** Why the hub did not say where it sends notices, or null when it did. */
  why?: string | null;
}

const SetUp = ({
  canSave = true,
  cloudflare,
  id,
  places = null,
  settings = null,
  tunnels,
  why = null,
}: IntegrationPageProps) => {
  const access = <AccessCard id={id} />;

  switch (id) {
    case "cloudflare": {
      return (
        <>
          {access}
          <CloudflareCard cloudflare={cloudflare} />
          {tunnels === undefined || tunnels.length === 0 ? null : (
            <Tunnels tunnels={tunnels} />
          )}
        </>
      );
    }

    case "discord":
    case "ntfy":
    case "slack":
    case "webhook": {
      return places === null ? (
        <WithoutPlaces access={access} why={why} />
      ) : (
        <NoticePlaces
          access={access}
          canSave={canSave}
          places={places}
          service={id}
          settings={settings}
        />
      );
    }

    case "instabox":
    case "upstash": {
      return <HostedBox id={id} />;
    }

    case "mcp": {
      return (
        <>
          {access}
          <McpCard />
        </>
      );
    }

    default: {
      return id satisfies never;
    }
  }
};

/** One integration's own page, the same before it is connected and after: what it is, what the hub does with it, and how to connect or change it. */
export const IntegrationPage = (props: IntegrationPageProps) => {
  const { about, doc, name } = INTEGRATIONS[props.id];

  return (
    <div className={`${COLUMN} gap-6 pt-8`}>
      <header className="flex items-center gap-3">
        <IntegrationTile id={props.id} />
        <div className="min-w-0 flex-1">
          <h1 className="font-heading text-lg">{name}</h1>
          <p className="text-muted text-sm">{about}</p>
        </div>
        <a className={PILL} href={doc} rel="noreferrer" target="_blank">
          Docs
          <LinkOutIcon />
        </a>
      </header>
      <SetUp {...props} />
    </div>
  );
};

const CHANGES: Partial<Record<IntegrationId, Ask>> = {
  cloudflare: "connect-cloudflare",
  discord: "add-notice-place",
  ntfy: "add-notice-place",
  slack: "add-notice-place",
  webhook: "add-notice-place",
};

const leadsTo = ({ id, kind }: Standing) => {
  if (kind === "broken") {
    return "Review";
  }

  return kind === "connected" ? "Manage" : INTEGRATIONS[id].action;
};

const Row = ({ standing }: { standing: Standing }) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);
  const { id, kind, lastAt = null, said } = standing;
  const { about, name } = INTEGRATIONS[id];
  const may = useMay();
  const ask = CHANGES[id];
  const label = ask === undefined || may(ask) ? leadsTo(standing) : "View";

  return (
    <li
      className={`hover:bg-fg/4 group relative transition-[background-color] duration-(--speed-quick) ${INTEGRATION_ROW}`}
    >
      <IntegrationTile id={id} />
      <div className={INTEGRATION_WORDS}>
        <h3 className="font-heading text-sm">
          <PageLink
            className={WHOLE_LINK}
            href={hrefOf({ integration: id, kind: "integrations" })}
          >
            {name}
          </PageLink>
        </h3>
        <p
          className={`text-sm wrap-anywhere ${INTEGRATION_ABOUT} ${kind === "broken" ? "flex gap-2" : "text-muted"}`}
        >
          {kind === "broken" ? <SeverityMark severity="warning" /> : null}
          <span className="min-w-0">
            {said ?? about}
            {lastAt === null ? null : ` Last sent ${ago(lastAt, now)}.`}
          </span>
        </p>
      </div>
      <span className="text-muted group-hover:text-fg shrink-0 text-sm transition-[color] duration-(--speed-quick)">
        {label}
      </span>
    </li>
  );
};

const Rows = ({ standings }: { standings: readonly Standing[] }) => (
  <ul className={`${CARD} divide-line flex flex-col divide-y`}>
    {standings.map((standing) => (
      <Row key={standing.id} standing={standing} />
    ))}
  </ul>
);

interface StandingRowsProps {
  standings: readonly Standing[];
  why: string | null;
}

const StandingRows = ({ standings, why }: StandingRowsProps) => {
  const connected = standings.filter(({ kind }) => kind !== "open");
  const open = standings.filter(({ kind }) => kind === "open");

  return (
    <>
      <Section title="Connected">
        {connected.length === 0 ? (
          <EmptyCard>
            {why === null
              ? "Nothing yet. Pick one below to connect it."
              : "Nothing the hub has told of."}
          </EmptyCard>
        ) : (
          <Rows standings={connected} />
        )}
      </Section>
      {why === null ? null : <NotSaid why={why} />}
      {open.length === 0 ? null : (
        <Section title="Can be connected">
          <Rows standings={open} />
        </Section>
      )}
    </>
  );
};

interface IntegrationsProps {
  /** How the hub stands with each, or null while it has not said. */
  standings: readonly Standing[] | null;
  /** Why the hub did not say where it sends notices, or null when it did. */
  why?: string | null;
}

/** Everything outside devbox that the hub works with, a row each that leads to its own page: what is connected, then what can be. */
export const Integrations = ({ standings, why = null }: IntegrationsProps) => (
  <div className={`${COLUMN} gap-8 pt-8`}>
    <h1 className="font-heading text-lg">Integrations</h1>
    {standings === null ? (
      <Waiting>
        <StandingsWords />
      </Waiting>
    ) : (
      <StandingRows standings={standings} why={why} />
    )}
    <Section title="Hosted boxes">
      <Rows standings={HOSTED_STANDINGS} />
    </Section>
  </div>
);

const useAgents = () => {
  const { rows, why } = useSyncExternalStore(
    agentTokensStore.subscribe,
    agentTokensStore.getState,
    agentTokensStore.getServerState
  );

  return { agents: rows?.length ?? null, asked: rows !== null || why !== null };
};

interface IntegrationsPartProps {
  id: IntegrationId | undefined;
  snapshot: Pick<Snapshot, "cloudflare" | "generatedAt" | "tunnels">;
}

const All = ({
  snapshot: { cloudflare, generatedAt },
}: Pick<IntegrationsPartProps, "snapshot">) => {
  const { places, why } = useNoticePlaces(generatedAt);
  const { agents, asked } = useAgents();
  const { answer } = useHubSettings();
  const settings = answer.kind === "read" ? answer.settings : null;

  const isTold =
    (places !== null || why !== null) && asked && answer.kind !== "asked";

  return (
    <Integrations
      standings={
        isTold ? standingsOf({ agents, cloudflare, places, settings }) : null
      }
      why={places === null ? why : null}
    />
  );
};

const NoticeService = ({
  id,
  snapshot: { cloudflare, generatedAt },
}: Pick<IntegrationsPartProps, "snapshot"> & { id: IntegrationId }) => {
  const { canSave, places, why } = useNoticePlaces(generatedAt);
  const { answer } = useHubSettings();

  const isTold =
    answer.kind !== "asked" ||
    (places ?? []).some(({ service }) => service === id);

  return (
    <IntegrationPage
      canSave={canSave}
      cloudflare={cloudflare}
      id={id}
      places={isTold ? places : null}
      settings={answer.kind === "read" ? answer.settings : null}
      why={why}
    />
  );
};

/** The Integrations page or one of its own. Only what the hub has to be asked for waits. */
export const IntegrationsPart = ({ id, snapshot }: IntegrationsPartProps) => {
  if (id === undefined) {
    return <All snapshot={snapshot} />;
  }

  return isNoticeService(id) ? (
    <NoticeService id={id} key={id} snapshot={snapshot} />
  ) : (
    <IntegrationPage
      cloudflare={snapshot.cloudflare}
      id={id}
      key={id}
      tunnels={snapshot.tunnels}
    />
  );
};
