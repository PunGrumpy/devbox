"use client";

import {
  Badge,
  CARD,
  EmptyCard,
  QUIET_LINK,
  Section,
} from "@/components/frame";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Mending, Refused, useProjectActs } from "@/components/project-acts";
import { exactTime } from "@/lib/activity";
import { ago } from "@/lib/machines";
import { NEEDED_KEY, roleOf, shortOf, whyText } from "@/lib/projects";
import type { Project, Release } from "@/lib/projects";
import { hrefOf, router } from "@/lib/route";

/** When something was, in words that count on, with the exact time on hover. */
export const When = ({ at, now }: { at: string; now: number }) => (
  <time className="tabular-nums" dateTime={at} title={exactTime(at)}>
    {ago(at, now)}
  </time>
);

/** What a release was built from: the commit or the digest, cut short. */
export const Of = ({ release }: { release: Release }) => {
  const short = shortOf(release);

  return short === null ? null : (
    <Clipped className="text-muted max-w-full font-mono text-xs">
      {short}
    </Clipped>
  );
};

/** The release a rollback went back to, and nothing for any other. */
export const Back = ({ release: { back } }: { release: Release }) =>
  back === null ? null : (
    <span className="text-muted">{`Back to release ${back}`}</span>
  );

const OUTCOME_MARK = new Map([
  ["deploying", "running"],
  ["failed", "failed"],
]);

/** What a release is to its project now, with a mark when it is on its way or failed. */
export const Role = ({
  project,
  release,
}: {
  project: Project;
  release: Release;
}) => {
  const { deployment } = project;
  const role = roleOf(release, project);

  const mark =
    role === NEEDED_KEY ? undefined : OUTCOME_MARK.get(release.outcome);

  if (
    role === "Live" ||
    (mark === undefined && release.id === deployment.kept)
  ) {
    return <Badge>{role}</Badge>;
  }

  return (
    <span
      className={`flex items-center gap-2 ${mark === "failed" ? "text-fg" : "text-muted"}`}
    >
      {mark === undefined ? null : <RunMark status={mark} />}
      {role}
    </span>
  );
};

interface ReleaseRowProps {
  now: number;
  project: Project;
  /** Whether its machine lets the hub read what each deploy said. */
  readable: boolean;
  release: Release;
}

const ReleaseRow = ({ now, project, readable, release }: ReleaseRowProps) => {
  const { machine, name } = project;

  return (
    <li className="flex flex-col gap-1 px-4 py-3 text-sm">
      <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="tabular-nums">{`Release ${release.id}`}</span>
        <Back release={release} />
        <Of release={release} />
        <Role project={project} release={release} />
        <span className="flex w-full items-baseline gap-4 @lg:ml-auto @lg:w-auto">
          <span className="text-muted min-w-0 wrap-anywhere">
            {`${release.askedBy}, `}
            <When at={release.askedAt} now={now} />
          </span>
          {readable ? (
            <PageLink
              aria-label={`View the log of release ${release.id}`}
              className={`${QUIET_LINK} ml-auto`}
              href={hrefOf({
                machine,
                name,
                kind: "project",
                release: release.id,
                tab: "logs",
              })}
            >
              View log
            </PageLink>
          ) : null}
        </span>
      </span>
      {release.why === null ||
      roleOf(release, project) === NEEDED_KEY ? null : (
        <span className="text-muted wrap-anywhere">{whyText(release.why)}</span>
      )}
    </li>
  );
};

interface ReleasesProps extends Omit<ReleaseRowProps, "release"> {
  releases: readonly Release[];
}

const Rows = ({ releases, ...row }: ReleasesProps) => (
  <ol className={`${CARD} divide-line flex flex-col divide-y`}>
    {releases.map((release) => (
      <ReleaseRow key={release.id} release={release} {...row} />
    ))}
  </ol>
);

const FEW = 3;

/** The newest few releases, for a page that leads to all of them. */
export const NewestReleases = (row: Omit<ReleasesProps, "releases">) => {
  const { machine, name, releases } = row.project;

  return releases.length === 0 ? null : (
    <Section
      action={
        <PageLink
          className={QUIET_LINK}
          href={hrefOf({ machine, name, kind: "project", tab: "releases" })}
        >
          {releases.length === 1 ? "See it" : `See all ${releases.length}`}
        </PageLink>
      }
      title="Newest releases"
    >
      <Rows {...row} releases={releases.slice(0, FEW)} />
    </Section>
  );
};

interface AllReleasesProps extends Omit<ReleasesProps, "releases"> {
  /** Whether the project can go back to the release its machine keeps. */
  canRollBack: boolean;
}

/** Every release its machine remembers, newest first, and the way back to the one it keeps. */
export const AllReleases = ({ canRollBack, ...row }: AllReleasesProps) => {
  const { now, project } = row;
  const { machine, name, releases } = project;

  const control = useProjectActs(project, () => {
    router.navigate({ machine, name, kind: "project", tab: "overview" });
  });

  if (releases.length === 0) {
    return <EmptyCard>No releases yet. A deploy makes the first.</EmptyCard>;
  }

  return (
    <Section
      action={
        <Mending
          control={control}
          mend={canRollBack ? "roll-back" : null}
          now={now}
          project={project}
        />
      }
      count={releases.length}
      title="Releases"
    >
      <div className="flex flex-col gap-2">
        <Refused control={control} />
        <Rows {...row} releases={releases} />
      </div>
    </Section>
  );
};
