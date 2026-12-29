import { TerminalIcon } from "@/components/icons";
import { Logo } from "@/components/logo";
import { hostName, TERMINAL } from "@/lib/agents";
import type { FleetAgent } from "@/lib/agents";
import { isAgentUnsaid } from "@/lib/work";

/** The mark of the app an agent runs in, which the words beside it name. */
export const HostMark = ({
  host,
  size = 12,
}: Pick<FleetAgent, "host"> & { size?: number }) => {
  if (host === null) {
    return null;
  }

  return host === TERMINAL ? (
    <TerminalIcon height={size} width={size} />
  ) : (
    <Logo fit id={host} name={hostName(host)} size={size} />
  );
};

interface AgentPlaceProps {
  agent: FleetAgent;
  /** What `whereOf` or `whereHere` says of it. */
  where: string;
}

/** Where an agent is, after the mark of the app it runs in, and which agent it is for a screen reader. */
export const AgentPlace = ({ agent, where }: AgentPlaceProps) => (
  <>
    {isAgentUnsaid(agent) ? (
      <span className="sr-only">{`${agent.name}, `}</span>
    ) : null}
    {agent.host === null ? null : (
      <span className="mr-1 inline-flex -translate-y-px align-middle">
        <HostMark host={agent.host} />
      </span>
    )}
    {where}
  </>
);
