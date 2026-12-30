import { memo } from "react";
import type { ReactNode } from "react";

import { ItemAct } from "@/components/attention";
import { DatabaseMending } from "@/components/database-acts";
import {
  EmptyCard,
  ROW_GRID,
  SMALL_ACTION,
  WHOLE_LINK,
} from "@/components/frame";
import { Outline } from "@/components/icons";
import {
  Line,
  LINE_ACT,
  LINE_LEAD,
  LINE_NOTE,
  LineGroup,
  Lines,
} from "@/components/lines";
import {
  MachineRowMenu,
  MachineRowNotice,
  useMachineControls,
} from "@/components/machine-card";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import {
  Mending,
  ProjectMenu,
  Refused,
  useProjectActs,
} from "@/components/project-acts";
import { SubjectMark } from "@/components/subject-mark";
import type { Reach } from "@/lib/actions";
import { saidOf, SEVERITY_LABEL } from "@/lib/attention";
import { useFilled } from "@/lib/filled";
import { databaseTabFor, idOf, LOOK_BANDS, tabFor } from "@/lib/look";
import type { Look } from "@/lib/look";
import { ago } from "@/lib/machines";
import { entryName } from "@/lib/market-ids";
import { releaseAges } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { hrefOf, router } from "@/lib/route";
import { saysTheSame } from "@/lib/same";
import type { Subject as Named } from "@/lib/subject";
import { whatItIs } from "@/lib/summary";

const saysOf = (look: Look) => {
  if (look.kind === "requests") {
    return {
      detail: look.detail,
      href: hrefOf({ kind: "settings", section: "people" }),
      sentence: look.sentence,
    };
  }

  if (look.kind === "notice-place") {
    return {
      detail: look.detail,
      href: hrefOf({ entry: look.place.service, kind: "marketplace" }),
      sentence: look.sentence,
    };
  }

  if (look.kind === "database") {
    const { machine, name } = look.database;

    return {
      detail: look.detail,
      href: hrefOf({
        machine,
        name,
        kind: "database",
        tab: databaseTabFor(look.trouble),
      }),
      sentence: look.sentence,
    };
  }

  if (look.kind === "project") {
    const { machine, name } = look.project;

    return {
      detail: look.detail,
      href: hrefOf({
        machine,
        name,
        kind: "project",
        tab: tabFor(look.trouble),
      }),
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

const namesOf = (look: Look) => {
  if (look.kind === "requests") {
    return ["People", "Who may use this hub"];
  }

  if (look.kind === "notice-place") {
    return [look.place.name, `Notices on ${entryName(look.place.service)}`];
  }

  if (look.kind === "machine") {
    return [look.machine.name, whatItIs(look.machine, { provider: false })];
  }

  return look.kind === "database"
    ? [look.database.name, `Database on ${look.database.machine}`]
    : [look.project.name, `Project on ${look.project.machine}`];
};

const subjectOf = (look: Exclude<Look, { readonly kind: "requests" }>) => {
  if (look.kind === "notice-place") {
    return { id: look.place.service, kind: "entry" } satisfies Named;
  }

  return look.kind === "project"
    ? { kind: look.kind, project: look.known ?? look.project }
    : look;
};

const LookMark = ({ look }: { look: Look }) =>
  look.kind === "requests" ? (
    <Outline className="text-muted size-5 shrink-0" name="people" />
  ) : (
    <SubjectMark className="size-5" subject={subjectOf(look)} />
  );

const Subject = ({ look }: { look: Look }) => {
  const [name, about] = namesOf(look);

  return (
    <div className="flex min-w-0 items-center gap-3 @max-4xl:pr-10">
      <LookMark look={look} />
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

const MENU_CELL =
  "relative z-1 flex @max-4xl:absolute @max-4xl:top-3 @max-4xl:right-3";

interface ShellProps {
  act: ReactNode;
  look: Look;
  menu: ReactNode;
  notice?: ReactNode;
  now: number;
}

const CardShell = ({ act, look, menu, notice, now }: ShellProps) => {
  const { detail, href, sentence } = saysOf(look);

  return (
    <li className={`hover:bg-fg/4 relative items-start ${ROW_GRID}`}>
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
          {act}
        </div>
      </div>
      <time
        className="text-muted text-xs leading-5.25 whitespace-nowrap tabular-nums empty:hidden @max-4xl:pl-4.5 @4xl:col-start-3"
        dateTime={look.at ?? undefined}
      >
        {look.at === null ? null : ago(look.at, now)}
      </time>
      <span className={`${MENU_CELL} @4xl:col-start-4`}>{menu}</span>
      <div className="relative z-1 col-span-full empty:hidden">{notice}</div>
    </li>
  );
};

const LineShell = ({ act, look, menu, notice, now }: ShellProps) => {
  const { detail, href, sentence } = saysOf(look);
  const [name = "", about] = namesOf(look);

  return (
    <Line
      about={about}
      act={act}
      end={
        look.at === null ? null : (
          <time dateTime={look.at}>{ago(look.at, now)}</time>
        )
      }
      id={idOf(look)}
      mark={<LookMark look={look} />}
      menu={menu}
      name={<Clipped className="text-fg">{name}</Clipped>}
      words={
        <>
          <SeverityMark severity={look.severity} />
          <span className="sr-only">{`${SEVERITY_LABEL[look.severity]}: `}</span>
          <PageLink className={LINE_LEAD} href={href}>
            <Clipped under=".line">
              {sentence}
              {detail === null ? null : (
                <span className="text-muted">{` ${detail}`}</span>
              )}
            </Clipped>
          </PageLink>
        </>
      }
    >
      {notice === undefined ? null : <div className={LINE_NOTE}>{notice}</div>}
    </Line>
  );
};

const CARD = {
  act: "relative z-1 mt-2 flex empty:hidden",
  note: "relative z-1 mt-2 empty:hidden",
  Shell: CardShell,
  saidUnder: "relative z-1 empty:hidden [&>*]:mt-2",
};

const LINE = {
  act: LINE_ACT,
  note: LINE_NOTE,
  Shell: LineShell,
  saidUnder: LINE_NOTE,
} satisfies typeof CARD;

interface FramedProps {
  frame: typeof CARD;
}

type Of<Kind extends Look["kind"]> = Extract<Look, { readonly kind: Kind }>;

const MachineLook = ({
  look,
  now,
  reach: { cloudflare, latest },
  frame: { act, saidUnder, Shell },
}: LookRowProps & FramedProps & { look: Of<"machine"> }) => {
  const { item, machine } = look;
  const controls = useMachineControls(machine, latest, cloudflare);

  return (
    <Shell
      act={
        <ItemAct
          cells={{
            act,
            button: SMALL_ACTION,
            note: saidUnder,
          }}
          item={item}
          machine={machine}
          now={now}
        />
      }
      look={look}
      menu={
        <MachineRowMenu
          controls={controls}
          machine={machine}
          shown={saidOf(item).action.kind === "update" ? "update" : null}
        />
      }
      notice={<MachineRowNotice controls={controls} />}
      now={now}
    />
  );
};

const KnownLook = ({
  known,
  look,
  now,
  frame: { act, note, Shell },
}: FramedProps & {
  known: Project;
  look: Of<"project">;
  now: number;
}) => {
  const { acts, canChange, mend } = look;
  const { machine, name } = known;
  const to = { machine, name, kind: "project", tab: "overview" } as const;

  const control = useProjectActs(known, () => {
    router.navigate(to);
  });

  return (
    <Shell
      act={
        <>
          <div className={act}>
            <Mending control={control} mend={mend} now={now} project={known} />
          </div>
          <div className={note}>
            <Refused control={control} />
          </div>
        </>
      }
      look={look}
      menu={
        <ProjectMenu
          acts={acts}
          canChange={canChange}
          control={control}
          now={now}
          project={known}
          shown={acts.find((each) => each === mend)}
        />
      }
      now={now}
    />
  );
};

const DatabaseRow = ({
  look,
  now,
  frame: { act, Shell },
}: FramedProps & { look: Of<"database">; now: number }) => (
  <Shell
    act={
      <DatabaseMending
        className={act}
        database={look.database}
        mend={look.mend}
        tab={databaseTabFor(look.trouble)}
      />
    }
    look={look}
    menu={null}
    now={now}
  />
);

interface LookRowProps {
  look: Look;
  now: number;
  reach: Reach;
}

const Framed = ({ look, now, reach, frame }: LookRowProps & FramedProps) => {
  const { Shell } = frame;

  if (look.kind === "machine") {
    return <MachineLook look={look} now={now} reach={reach} frame={frame} />;
  }

  if (look.kind === "database") {
    return <DatabaseRow look={look} now={now} frame={frame} />;
  }

  return look.kind === "notice-place" ||
    look.kind === "requests" ||
    look.known === null ? (
    <Shell act={null} look={look} menu={null} now={now} />
  ) : (
    <KnownLook known={look.known} look={look} now={now} frame={frame} />
  );
};

const isSame = saysTheSame(({ look, now }: LookRowProps) => [
  look.at === null ? null : ago(look.at, now),
  ...(look.kind === "project" && look.known !== null
    ? releaseAges(look.known, now)
    : []),
]);

/**
 * One thing that needs a look, as Home has it: what it is about, what is wrong, since when, the one
 * act that mends it best, and a menu of everything else that can be done to what it names.
 */
export const LookRow = memo(
  (row: LookRowProps) => <Framed {...row} frame={CARD} />,
  isSame
);

const LookLine = memo(
  (row: LookRowProps) => <Framed {...row} frame={LINE} />,
  isSame
);

LookRow.displayName = "LookRow";

LookLine.displayName = "LookLine";

interface NeedsALookProps {
  looks: readonly Look[];
  now: number;
  reach: Reach;
}

/**
 * Everything on the hub that needs a look, one row each: what a machine raises, and a project or a
 * database that is down or failed, a place notices do not reach, or people who asked to join, by how soon it wants the person. Home says one thing for each machine;
 * this page says them all, and is where a link about any of them can lead.
 */
export const NeedsALook = ({ looks, now, reach }: NeedsALookProps) => {
  const groups = LOOK_BANDS.map(({ severity, title }) => ({
    held: looks.filter((look) => look.severity === severity),
    title,
  }));

  const fill = useFilled(groups.flatMap(({ held }) => held));

  return looks.length === 0 ? (
    <EmptyCard>
      Nothing needs a look. A deploy that fails, a machine that goes offline and
      an agent that waits for you show here.
    </EmptyCard>
  ) : (
    <Lines show={fill.show}>
      {groups.map(({ held, title }) => (
        <LineGroup fill={fill} key={title} of={held} title={title}>
          {(look) => (
            <LookLine key={idOf(look)} look={look} now={now} reach={reach} />
          )}
        </LineGroup>
      ))}
    </Lines>
  );
};
