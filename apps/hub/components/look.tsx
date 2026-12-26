import { ItemAct } from "@/components/attention";
import { Band } from "@/components/band";
import { SystemMark } from "@/components/brand";
import { EmptyCard, SMALL_ACTION, WHOLE_LINK } from "@/components/frame";
import { Outline } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { saidOf, SEVERITY_LABEL } from "@/lib/attention";
import { idOf, LOOK_BANDS } from "@/lib/look";
import type { Look } from "@/lib/look";
import { ago } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { whatItIs } from "@/lib/summary";

const saysOf = (look: Look) => {
  if (look.kind === "project") {
    const { machine, name } = look.project;

    return {
      detail: look.detail,
      href: hrefOf({ kind: "project", machine, name }),
      sentence: look.sentence,
    };
  }

  const { action, detail, sentence } = saidOf(look.item);

  return {
    href:
      action.kind === "link"
        ? action.href
        : hrefOf({
            kind: "machine",
            name: look.machine.name,
            tab: "overview",
          }),
    detail,
    sentence,
  };
};

const Subject = ({ look }: { look: Look }) => {
  const [name, about] =
    look.kind === "machine"
      ? [look.machine.name, whatItIs(look.machine, { provider: false })]
      : [look.project.name, `Project on ${look.project.machine}`];

  return (
    <div className="flex min-w-0 items-center gap-3">
      {look.kind === "machine" ? (
        <SystemMark className="size-5 shrink-0" machine={look.machine} />
      ) : (
        <Outline className="text-muted size-5 shrink-0" name="projects" />
      )}
      <div className="min-w-0 flex-1">
        <h3 className="font-heading text-sm leading-5.25">
          <Clipped>{name}</Clipped>
        </h3>
        <p className="text-muted text-xs leading-normal wrap-anywhere">
          {about}
        </p>
      </div>
    </div>
  );
};

/** One thing that needs a look: what it is about, what is wrong, and since when. */
export const LookRow = ({ look, now }: { look: Look; now: number }) => {
  const { detail, href, sentence } = saysOf(look);

  return (
    <li className="hover:bg-fg/4 rounded-panel relative grid min-w-0 items-start gap-x-6 gap-y-2 px-3 py-3 text-sm leading-normal @4xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_auto]">
      <Subject look={look} />
      <div className="flex min-w-0 gap-2 wrap-anywhere">
        <SeverityMark severity={look.severity} />
        <div className="min-w-0">
          <p>
            <span className="sr-only">{`${SEVERITY_LABEL[look.severity]}: `}</span>
            <PageLink className={WHOLE_LINK} href={href}>
              {sentence}
            </PageLink>
          </p>
          {detail === null ? null : (
            <p className="text-muted max-w-(--measure) text-xs">{detail}</p>
          )}
          {look.kind === "machine" ? (
            <ItemAct
              cells={{
                act: "relative z-1 mt-2 flex empty:hidden",
                button: SMALL_ACTION,
                note: "relative z-1 empty:hidden [&>*]:mt-2",
              }}
              item={look.item}
              machine={look.machine}
            />
          ) : null}
        </div>
      </div>
      {look.at === null ? null : (
        <time
          className="text-muted text-xs leading-5.25 whitespace-nowrap tabular-nums @max-4xl:pl-4.5"
          dateTime={look.at}
        >
          {ago(look.at, now)}
        </time>
      )}
    </li>
  );
};

interface NeedsALookProps {
  looks: readonly Look[];
  now: number;
}

/**
 * Everything on the hub that needs a look, one row each: what a machine raises and a project that
 * is down or did not deploy, by how soon it wants the person. Home says one thing for each machine;
 * this page says them all, and is where a link about any of them can lead.
 */
export const NeedsALook = ({ looks, now }: NeedsALookProps) =>
  looks.length === 0 ? (
    <EmptyCard>
      Nothing needs a look. A deploy that fails, a machine that goes offline and
      an agent that waits for you show here.
    </EmptyCard>
  ) : (
    <div className="@container flex flex-col gap-6">
      {LOOK_BANDS.map(({ severity, title }) => {
        const held = looks.filter((look) => look.severity === severity);

        return held.length === 0 ? null : (
          <Band
            key={severity}
            rows={held.map((look) => (
              <LookRow key={idOf(look)} look={look} now={now} />
            ))}
            title={title}
          />
        );
      })}
    </div>
  );
