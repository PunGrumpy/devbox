import { memo, useEffect, useEffectEvent, useId, useRef } from "react";
import type { ReactNode } from "react";

import { hub } from "@/components/factory-hub";
import type { FleetAccount } from "@/lib/accounts";
import { hostName, needsText } from "@/lib/agents";
import type { FleetAgent } from "@/lib/agents";
import { roomiest, roomLeft, signsInFirst, STATUS_LABEL } from "@/lib/factory";
import type { Machine } from "@/lib/machines";
import { titleOf } from "@/lib/work";
import {
  changedAt,
  pullRequestText,
  sinceText,
  stoppedBy,
  wayTo,
} from "@/lib/work-found";

const OpenThread = ({
  className,
  link,
  words,
}: {
  className?: string;
  link: string;
  words: string;
}) => {
  const { LinkOutIcon, PRIMARY } = hub();

  return (
    <a
      className={className ?? PRIMARY}
      data-act
      href={link}
      rel="noreferrer"
      target="_blank"
    >
      <span className="inline-flex items-center gap-2">
        {words}
        <LinkOutIcon className="size-3.5 shrink-0" />
      </span>
    </a>
  );
};

const openWords = ({ host, status }: FleetAgent) =>
  `${status === "blocked" ? "Answer" : "Open"} in ${hostName(host ?? "t3")}`;

const Way = ({
  agent,
  className,
}: {
  agent: FleetAgent;
  className?: string;
}) => {
  const { ACTION, hrefOf, PageLink } = hub();

  return agent.link === null ? (
    <PageLink
      className={className ?? ACTION}
      data-act
      href={hrefOf({ kind: "machine", name: agent.machine, tab: "overview" })}
    >
      See the machine
    </PageLink>
  ) : (
    <OpenThread
      className={className}
      link={agent.link}
      words={openWords(agent)}
    />
  );
};

const said = (
  agent: FleetAgent,
  accounts: readonly FleetAccount[],
  now: number
) => {
  const account = agent.thread?.account ?? null;
  const stopped = stoppedBy(agent, now);

  if (agent.link === null) {
    return `${agent.status === "blocked" ? "Answer it" : "Look at it"} ${wayTo(agent)}.`;
  }

  if (agent.status === "blocked") {
    return "What it asks stays on its machine, so you read it there.";
  }

  if (stopped === null || account === null) {
    return "Why it failed stays on its machine, so you read it there.";
  }

  const other = roomiest(accounts, agent.machine, account);

  return other === null
    ? `${stopped}.`
    : `${stopped}. ${other.account.name} has ${roomLeft(other)}% left.`;
};

/** Whether somebody signed the account of a machine in from this page, before the machine says so. */
export type IsSignedIn = (machine: string, account: string) => boolean;

interface NeedProps {
  accounts: readonly FleetAccount[];
  agent: FleetAgent;
  isSignedIn: IsSignedIn;
  machine: Machine | null;
  now: number;
}

const Need = ({ accounts, agent, isSignedIn, machine, now }: NeedProps) => {
  const {
    AgentMark,
    Clipped,
    HostMark,
    PullRequestIcon,
    QUIET_LINK,
    SignInFirst,
  } = hub();

  const title = useId();
  const { host, project, status } = agent;
  const at = changedAt(agent);
  const pullRequest = pullRequestText(agent);

  const out = machine === null ? null : signsInFirst(agent, machine);

  const isBack = out !== null && isSignedIn(agent.machine, out.id);

  const words = isBack
    ? "Its account is signed in again, so it can go on."
    : said(agent, accounts, now);

  return (
    <article aria-labelledby={title} className="factory-card">
      <div className="min-w-0">
        <p className="text-destructive font-heading flex items-center gap-2">
          <AgentMark status={status} />
          {STATUS_LABEL[status]}
          {at === null ? null : (
            <time
              className="text-muted text-xs tabular-nums"
              dateTime={new Date(at).toISOString()}
            >
              {sinceText(at, now)}
            </time>
          )}
        </p>
        <h3 className="factory-asked font-heading" id={title}>
          <Clipped lines={2}>{titleOf(agent)}</Clipped>
        </h3>
        <p className="factory-facts text-muted text-xs">
          <HostMark host={host} />
          <Clipped>
            {[
              project ?? agent.name,
              `on ${agent.machine}`,
              agent.account === null ? "" : `· ${agent.account}`,
            ].join(" ")}
          </Clipped>
          {pullRequest === null ? null : (
            <span className="factory-request-of tabular-nums">
              <PullRequestIcon className="size-3 shrink-0" />
              <span className="sr-only">Pull request </span>
              {pullRequest}
            </span>
          )}
        </p>
        <p className="factory-words">
          <Clipped lines={2}>{words}</Clipped>
        </p>
      </div>
      {out !== null && machine !== null ? (
        <SignInFirst
          account={out}
          key={agent.key}
          machine={machine}
          thread={<Way agent={agent} />}
          threadAfter={<Way agent={agent} className={QUIET_LINK} />}
        />
      ) : (
        <div className="factory-acts">
          <Way agent={agent} />
        </div>
      )}
    </article>
  );
};

interface StepProps {
  keyName: string;
  label: string;
  onHand: (key: string) => void;
  to: string | null;
  turn: string;
}

const Step = memo(({ keyName, label, onHand, to, turn }: StepProps) => {
  const { ChevronIcon, Tip } = hub();

  return (
    <Tip keys={[keyName]} label={label}>
      <button
        aria-disabled={to === null}
        aria-keyshortcuts={keyName}
        aria-label={label}
        className="factory-step"
        onClick={() => {
          if (to !== null) {
            onHand(to);
          }
        }}
        type="button"
      >
        <ChevronIcon className={`size-3.5 ${turn}`} />
      </button>
    </Tip>
  );
});

Step.displayName = "Step";

const focusAct = (card: HTMLElement | null) => {
  card?.querySelector<HTMLElement>("[data-act]")?.focus();
};

interface NeedsYouProps {
  accounts: readonly FleetAccount[];
  /** Those that need a person, in the order they come up. */
  agents: readonly FleetAgent[];
  /** The key of the one on the card. */
  hand: string | null;
  isSignedIn: IsSignedIn;
  machines: readonly Machine[];
  now: number;
  onHand: (key: string) => void;
  /** What stands in the card's place when nobody needs anything. */
  quiet: ReactNode;
}

/**
 * The one agent that needs a person now, with the act that settles it, and the way to the next. Its
 * card stays the same until the person moves on or the agent no longer needs them. `J` and `K` go to
 * the next and the one before it, and put the keyboard on its act.
 */
export const NeedsYou = memo(
  ({
    accounts,
    agents,
    hand,
    isSignedIn,
    machines,
    now,
    onHand,
    quiet,
  }: NeedsYouProps) => {
    const heading = useId();
    const card = useRef<HTMLElement>(null);
    const wanted = useRef<string | null>(null);
    const at = agents.findIndex(({ key }) => key === hand);
    const agent = agents[at];

    const onKey = useEffectEvent((event: KeyboardEvent) => {
      const { FACTORY_KEYS, isTakenElsewhere, keyOf } = hub();

      const by = new Map<string, number>([
        [FACTORY_KEYS.next, 1],
        [FACTORY_KEYS.previous, -1],
      ]).get(keyOf(event));

      if (by === undefined || agent === undefined || isTakenElsewhere(event)) {
        return;
      }

      event.preventDefault();

      const next = agents[at + by];

      if (next === undefined) {
        focusAct(card.current);
      } else {
        wanted.current = next.key;
        onHand(next.key);
      }
    });

    useEffect(() => {
      window.addEventListener("keydown", onKey);

      return () => {
        window.removeEventListener("keydown", onKey);
      };
    }, []);

    useEffect(() => {
      if (wanted.current !== null && wanted.current === hand) {
        wanted.current = null;
        focusAct(card.current);
      }
    }, [hand]);

    return (
      <section aria-labelledby={heading} className="factory-needs" ref={card}>
        <header className="factory-head">
          <h2 className="font-heading text-sm" id={heading}>
            Needs you{" "}
            {agents.length === 0 ? null : (
              <span className="text-destructive tabular-nums">
                {agents.length}
              </span>
            )}
          </h2>
          <output className="sr-only">
            {agents.length === 0
              ? "Nothing needs you"
              : needsText(agents.length)}
          </output>
          {agents.length < 2 ? null : (
            <div className="ml-auto flex items-center gap-1">
              <span className="text-muted mr-2 text-xs tabular-nums">
                {`${at + 1} of ${agents.length}`}
              </span>
              <Step
                keyName="K"
                label="Previous"
                onHand={onHand}
                to={agents[at - 1]?.key ?? null}
                turn="-rotate-90"
              />
              <Step
                keyName="J"
                label="Next"
                onHand={onHand}
                to={agents[at + 1]?.key ?? null}
                turn="rotate-90"
              />
            </div>
          )}
        </header>
        {agent === undefined ? (
          <div className="factory-card" data-quiet>
            <p className="font-heading text-lg">Nothing needs you.</p>
            <p className="text-muted">{quiet}</p>
          </div>
        ) : (
          <Need
            accounts={accounts}
            agent={agent}
            isSignedIn={isSignedIn}
            machine={
              machines.find(({ name }) => name === agent.machine) ?? null
            }
            now={now}
          />
        )}
      </section>
    );
  }
);

NeedsYou.displayName = "NeedsYou";
