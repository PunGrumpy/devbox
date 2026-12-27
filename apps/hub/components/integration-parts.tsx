import { IconTile, IntegrationMark } from "@/components/brand";
import { CARD, Section } from "@/components/frame";
import { INTEGRATIONS } from "@/lib/integrations";
import type { Access, IntegrationId } from "@/lib/integrations";

/** An integration's own mark, on the tile its row and its page open with. */
export const IntegrationTile = ({ id }: { id: IntegrationId }) => (
  <IconTile>
    <IntegrationMark className="text-muted size-5" id={id} />
  </IconTile>
);

const PARTS = [
  ["sends", "Sends"],
  ["reads", "Reads"],
  ["keeps", "Keeps"],
] as const satisfies readonly (readonly [keyof Access, string])[];

/** What the hub sends, reads and keeps once it is connected, or nothing for what it never talks to. */
export const AccessCard = ({ id }: { id: IntegrationId }) => {
  const { access } = INTEGRATIONS[id];

  return access === undefined ? null : (
    <Section title="What the hub does with it">
      <dl className={`${CARD} divide-line flex flex-col divide-y text-sm`}>
        {PARTS.map(([part, title]) => (
          <div
            className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-4 px-4 py-3"
            key={part}
          >
            <dt className="text-muted">{title}</dt>
            <dd>{access[part]}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
};
