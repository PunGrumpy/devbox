import type { PropsWithChildren, ReactNode } from "react";

import { HubLogo, Outline, TickMark } from "@/components/icons";
import { AgentMark, RunMark, SeverityMark } from "@/components/mark";
import { EntryTile } from "@/components/market-tile";
import { entryName, kindOf } from "@/lib/market-ids";
import type { EntryId, MarketKind } from "@/lib/market-ids";
import { hueOf } from "@/lib/marketplace";

const Bar = ({ height = 8, width }: { height?: number; width: number }) => (
  <span className="pic-bar" style={{ height, width }} />
);

const Words = ({ about, name }: { about: ReactNode; name: ReactNode }) => (
  <span className="pic-words">
    <span className="pic-name">{name}</span>
    <span className="pic-about">{about}</span>
  </span>
);

interface LineProps {
  about: ReactNode;
  end?: ReactNode;
  lead?: ReactNode;
  name: ReactNode;
}

const Line = ({ about, end, lead, name }: LineProps) => (
  <div className="pic-line">
    {lead}
    <Words about={about} name={name} />
    {end}
  </div>
);

const Head = ({ children, title }: PropsWithChildren<{ title: string }>) => (
  <div className="pic-head">
    <span className="pic-name">{title}</span>
    <span className="pic-about">{children}</span>
  </div>
);

interface PictureProps {
  id: EntryId;
}

const DUMPS = [
  ["Last night", "02:10", "1.2 GB"],
  ["Sunday", "02:10", "1.2 GB"],
  ["Saturday", "02:11", "1.1 GB"],
  ["Friday", "02:10", "1.1 GB"],
] as const;

const Database = ({ id }: PictureProps) => (
  <>
    <div className="pic-panel pic-far">
      <div className="pic-line pic-first">
        <EntryTile id={id} size={36} />
        <Words about="PostgreSQL 18 on box-1" name="shop-db" />
        <span className="pic-about">Running</span>
      </div>
      {DUMPS.map(([day, at, size]) => (
        <Line
          about={at}
          end={
            <>
              <span className="pic-about">{size}</span>
              <span className="pic-button pic-wide">Restore</span>
            </>
          }
          key={day}
          name={day}
        />
      ))}
    </div>
    <div className="pic-card pic-beside">
      <div className="pic-row">
        <Outline className="pic-glyph" name="projects" />
        <Words about="On box-1" name="shop" />
      </div>
      <div className="pic-code">
        DATABASE_URL
        <TickMark className="pic-tick" />
      </div>
    </div>
  </>
);

const NIGHTS = 14;
const KEPT = ["box-1", "box-2", "cloud-2", "mac-1", "edge-7"] as const;
const MISSED: ReadonlySet<string> = new Set(["cloud-2 9"]);

const Nights = ({ id }: PictureProps) => (
  <>
    <div className="pic-panel">
      <Head title="Backups">Last night, 02:10</Head>
      {KEPT.map((name) => (
        <div className="pic-line pic-nights" key={name}>
          <span className="pic-name">{name}</span>
          <span className="pic-dots">
            {Array.from({ length: NIGHTS }, (_, night) => (
              <i
                data-missed={MISSED.has(`${name} ${night}`) ? "" : undefined}
                key={night}
              />
            ))}
          </span>
        </div>
      ))}
    </div>
    <div className="pic-card pic-corner">
      <div className="pic-row">
        <EntryTile id={id} size={32} />
        <Words about="Encrypted on the machine" name="agent-backup" />
      </div>
    </div>
  </>
);

const WORK = [
  ["Add rate limits to the API", "api on box-1", "blocked"],
  ["Fix the flaky checkout test", "shop on box-1", "working"],
  ["Write the release notes", "docs on cloud-2", "working"],
  ["Move the cart to its own page", "shop on cloud-2", "working"],
  ["Sort the search results", "shop on box-1", "done"],
] as const;

const LEFT = [
  ["5 hours", 41],
  ["Week", 62],
] as const;

const Work = ({ id }: PictureProps) => (
  <>
    <div className="pic-panel">
      <Head title="Agents">3 at work</Head>
      {WORK.map(([name, about, status]) => (
        <Line
          about={about}
          end={<AgentMark status={status} />}
          key={name}
          lead={<EntryTile id={id} size={28} />}
          name={name}
        />
      ))}
    </div>
    {id === "claude" || id === "codex" ? (
      <div className="pic-card pic-corner">
        <span className="pic-name">work</span>
        {LEFT.map(([name, percent]) => (
          <div className="pic-meter" key={name}>
            <span className="pic-about">{name}</span>
            <span className="pic-track">
              <i style={{ width: `${percent}%` }} />
            </span>
            <span className="pic-about">{`${percent}%`}</span>
          </div>
        ))}
      </div>
    ) : null}
  </>
);

const CHANNELS = [72, 54, 80, 60, 66];

const Notice = ({ id }: PictureProps) => (
  <div className="pic-panel pic-chat">
    <div className="pic-side" data-of={id}>
      {CHANNELS.map((width) => (
        <Bar key={width} width={width} />
      ))}
    </div>
    <div className="pic-main">
      <Head title={id === "ntfy" ? "devbox" : "# on-call"}>{null}</Head>
      <div className="pic-message">
        <span className="pic-face" />
        <span className="pic-words pic-stand-in">
          <Bar width={90} />
          <Bar width={190} />
        </span>
      </div>
      <div className="pic-message">
        <span className="pic-face pic-own">
          <HubLogo className="size-4" />
        </span>
        <span className="pic-words">
          <span className="pic-name">
            devbox <span className="pic-about">09:41</span>
          </span>
          <span className="pic-text">The disk on box-1 is 91% full</span>
        </span>
      </div>
    </div>
  </div>
);

const Site = ({ children, host }: PropsWithChildren<{ host: string }>) => (
  <div className="pic-panel">
    <div className="pic-head">
      <span className="pic-lights" />
      <span className="pic-host">{host}</span>
      <span className="pic-lights pic-unseen" />
    </div>
    <div className="pic-page">{children}</div>
  </div>
);

const Thread = () => (
  <>
    <span className="pic-asked">Fix the flaky checkout test</span>
    <span className="pic-text">
      The test read the clock twice. It now reads it once.
    </span>
    <Bar width={230} />
    <Bar width={170} />
    <span className="pic-code">checkout.test.ts</span>
  </>
);

const Address = ({ id }: PictureProps) => (
  <>
    <Site host="box-1.example.com">
      <Thread />
    </Site>
    <div className="pic-card pic-corner">
      <div className="pic-row">
        <EntryTile id={id} size={32} />
        <Words about="No port open" name="box-1" />
      </div>
    </div>
  </>
);

const GOODS = [64, 48, 56];

const Browser = ({ id }: PictureProps) => (
  <>
    <Site host="localhost:3000">
      <Bar height={16} width={120} />
      <Bar width={210} />
      <div className="pic-goods">
        {GOODS.map((width) => (
          <span key={width}>
            <i />
            <Bar width={width} />
          </span>
        ))}
      </div>
    </Site>
    <div className="pic-card pic-corner">
      <div className="pic-row">
        <EntryTile id={id} size={32} />
        <Words about="Opened by Claude Code" name="Cart, on a phone" />
      </div>
    </div>
  </>
);

const COMMANDS: Partial<Record<EntryId, string>> = {
  go: "go version",
  java: "java --version",
  kubectl: "kubectl version --client",
  rust: "rustc --version",
  zig: "zig version",
};

const Shell = ({ id }: PictureProps) => (
  <div className="pic-panel pic-terminal">
    <div className="pic-head">
      <span className="pic-lights" />
      <span className="pic-about">box-1</span>
      <span className="pic-lights pic-unseen" />
    </div>
    <div className="pic-shell">
      <span>
        <b>$</b> {`devbox up --tools ${id}`}
      </span>
      <Bar width={210} />
      <Bar width={150} />
      <span>
        <b>$</b> {COMMANDS[id] ?? `${id} --version`}
      </span>
      <Bar width={110} />
      <span>
        <b>$</b> <i className="pic-cursor" />
      </span>
    </div>
  </div>
);

const Sessions = ({ id }: PictureProps) => (
  <div className="pic-panel pic-chat">
    <div className="pic-side">
      <div className="pic-row">
        <EntryTile id={id} size={24} />
        <span className="pic-name">{entryName(id)}</span>
      </div>
      <span className="pic-place" data-on="">
        shop <RunMark status="running" />
      </span>
      <span className="pic-place">
        api <SeverityMark severity="urgent" />
      </span>
      <span className="pic-place">
        docs <RunMark status="running" />
      </span>
    </div>
    <div className="pic-main">
      <div className="pic-page">
        <Thread />
      </div>
    </div>
  </div>
);

const READERS = [
  ["claude", "box-1", "Deploys shop"],
  ["codex", "box-1", "Reads every machine"],
  ["claude", "cloud-2", "Reads cloud-2"],
] as const satisfies readonly (readonly [EntryId, string, string])[];

const Everywhere = ({ id }: PictureProps) => (
  <div className="pic-tree">
    <div className="pic-card">
      <div className="pic-row">
        <EntryTile id={id} size={44} />
        <span className="pic-wide">
          <Words about="A token for each agent" name="This hub" />
        </span>
      </div>
    </div>
    <svg aria-hidden="true" className="pic-wires" viewBox="0 0 32 204">
      <path d="M0 102H32M16 30V174M16 30H32M16 174H32" />
    </svg>
    <div className="pic-ends">
      {READERS.map(([agent, machine, about]) => (
        <div className="pic-card" key={`${agent} ${machine}`}>
          <div className="pic-row">
            <EntryTile id={agent} size={28} />
            <Words about={about} name={`${entryName(agent)}, ${machine}`} />
          </div>
        </div>
      ))}
    </div>
  </div>
);

const OF_KIND = {
  "agent-tools": Everywhere,
  agents: Work,
  apps: Sessions,
  data: Nights,
  languages: Shell,
  network: Address,
  notices: Notice,
} as const satisfies Record<MarketKind, (props: PictureProps) => ReactNode>;

const OF_ENTRY: Partial<Record<EntryId, (props: PictureProps) => ReactNode>> = {
  "agent-browser": Browser,
  postgres: Database,
};

/**
 * What an entry gives a person, drawn small from the page's own parts on the entry's own colour.
 * It fills what it is put in, and says nothing to a screen reader, since the words beside it do.
 */
export const EntryPicture = ({ id }: PictureProps) => {
  const At = OF_ENTRY[id] ?? OF_KIND[kindOf(id)];
  const hue = hueOf(id);

  return (
    <div
      aria-hidden="true"
      className="pic"
      style={hue === null ? undefined : { color: hue }}
    >
      <At id={id} />
    </div>
  );
};
