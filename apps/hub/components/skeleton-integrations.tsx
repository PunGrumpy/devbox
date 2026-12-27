import {
  CARD,
  Card,
  CardFoot,
  COLUMN,
  INTEGRATION_ABOUT,
  INTEGRATION_ROW,
  INTEGRATION_WORDS,
  Section,
} from "@/components/frame";
import { AccessCard, IntegrationTile } from "@/components/integration-parts";
import { SettingWords } from "@/components/setting";
import { Skeleton, Word } from "@/components/skeleton-parts";
import {
  HOSTED_BOXES,
  HOSTED_STANDINGS,
  INTEGRATIONS,
  isNoticeService,
  MCP_STEPS,
  TOKEN_NOTE,
} from "@/lib/integrations";
import type { IntegrationId } from "@/lib/integrations";

/** Where the hub sends its notices on one service, before it has said. */
export const PlaceWords = () => <SettingWords names={[12]} />;

const Steps = ({ children }: { children: string }) => (
  <Card className="gap-3">
    <p className="text-muted text-sm">{children}</p>
    <span className="edge rounded-panel flex h-8.5 items-center overflow-hidden px-4 text-xs">
      <Word letters={36} />
    </span>
  </Card>
);

const SetUp = ({ id }: { id: IntegrationId }) => {
  if (isNoticeService(id)) {
    return <PlaceWords />;
  }

  if (id === "upstash" || id === "instabox") {
    return <Steps>{HOSTED_BOXES[id].steps}</Steps>;
  }

  return id === "mcp" ? (
    <Steps>{MCP_STEPS}</Steps>
  ) : (
    <div className={CARD}>
      <div className="p-4">
        <span className="edge rounded-panel block h-9.5" />
      </div>
      <CardFoot note={<p>{TOKEN_NOTE}</p>} />
    </div>
  );
};

const One = ({ id }: { id: IntegrationId }) => {
  const { about, name } = INTEGRATIONS[id];

  return (
    <div className={`${COLUMN} gap-6 pt-8`}>
      <div className="flex items-center gap-3">
        <IntegrationTile id={id} />
        <div className="min-w-0 flex-1">
          <p className="font-heading text-lg">{name}</p>
          <p className="text-muted text-sm">{about}</p>
        </div>
      </div>
      {isNoticeService(id) ? null : <AccessCard id={id} />}
      <SetUp id={id} />
    </div>
  );
};

const PARTS = [
  { rows: [9, 6], title: "Connected" },
  { rows: [8, 12, 5, 10], title: "Can be connected" },
];

/** The rows of the Integrations page, before the hub has said what it is connected to. */
export const StandingsWords = () => (
  <>
    {PARTS.map(({ rows, title }) => (
      <Section key={title} title={title}>
        <div className={`${CARD} divide-line flex flex-col divide-y`}>
          {rows.map((letters) => (
            <div className={INTEGRATION_ROW} key={letters}>
              <Skeleton className="size-9 rounded-(--radius-icon)" />
              <div className={INTEGRATION_WORDS}>
                <p className="text-sm">
                  <Word letters={letters} />
                </p>
                <p className={`text-sm ${INTEGRATION_ABOUT}`}>
                  <Word letters={letters + 24} />
                </p>
              </div>
            </div>
          ))}
        </div>
      </Section>
    ))}
  </>
);

const All = () => (
  <div className={`${COLUMN} gap-8 pt-8`}>
    <p className="font-heading text-lg">Integrations</p>
    <StandingsWords />
    <Section title="Hosted boxes">
      <div className={`${CARD} divide-line flex flex-col divide-y`}>
        {HOSTED_STANDINGS.map(({ id }) => (
          <div className={INTEGRATION_ROW} key={id}>
            <IntegrationTile id={id} />
            <div className={INTEGRATION_WORDS}>
              <p className="font-heading text-sm">{INTEGRATIONS[id].name}</p>
              <p className={`text-muted text-sm ${INTEGRATION_ABOUT}`}>
                {INTEGRATIONS[id].about}
              </p>
            </div>
          </div>
        ))}
      </div>
    </Section>
  </div>
);

/** The Integrations page or one of its own, before the hub has answered at all. */
export const IntegrationsSkeleton = ({
  id,
}: {
  id: IntegrationId | undefined;
}) => (id === undefined ? <All /> : <One id={id} />);
