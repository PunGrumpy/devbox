"use client";

import Image from "next/image";
import { useState } from "react";

import { PANEL } from "@/components/frame";
import { SkillSearch } from "@/components/skill-search";
import { monogramOf } from "@/lib/marks";
import { covers, sameRef, skillGroups, skillOf } from "@/lib/skills";
import type { SkillGroup, SkillRef } from "@/lib/skills";

const PICTURE = 20;

interface OwnerPictureProps {
  lit: boolean;
  owner: string;
}

const OwnerPicture = ({ lit, owner }: OwnerPictureProps) => {
  const [failed, setFailed] = useState(false);

  return (
    <span
      aria-hidden="true"
      className={`bg-wash grid size-5 shrink-0 place-items-center overflow-hidden rounded-full transition-[filter,opacity] duration-(--speed-quick) ease-(--ease-out) motion-reduce:transition-none ${lit ? "opacity-100 grayscale-0" : "opacity-55 grayscale"}`}
    >
      {failed ? (
        <span
          className="text-soft text-[0.6875rem] leading-none font-medium before:content-[attr(data-monogram)]"
          data-monogram={monogramOf(owner)}
        />
      ) : (
        <Image
          alt=""
          className="size-full object-cover"
          height={PICTURE}
          loading="lazy"
          onError={() => {
            setFailed(true);
          }}
          referrerPolicy="no-referrer"
          src={`https://github.com/${encodeURIComponent(owner)}.png?size=${PICTURE * 2}`}
          unoptimized
          width={PICTURE}
        />
      )}
    </span>
  );
};

interface ToggleProps {
  covered: boolean;
  on: boolean;
  onToggle: () => void;
  refOf: SkillRef;
  repo: string;
}

const Toggle = ({ covered, on, onToggle, refOf, repo }: ToggleProps) => {
  const skill = skillOf(refOf);
  const pressed = on || covered;

  return (
    <button
      aria-pressed={pressed}
      className="border-rule-half text-nav text-soft hover:bg-wash hover:text-ink aria-pressed:bg-wash aria-pressed:text-ink inline-flex h-6.5 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-lg border pr-2.5 pl-2 transition-[color,background-color,opacity] duration-(--speed-quick) disabled:cursor-default aria-pressed:border-transparent"
      disabled={covered}
      onClick={onToggle}
      type="button"
    >
      <span
        aria-hidden="true"
        className={`size-1.5 shrink-0 rounded-full transition-[background-color,scale] duration-(--speed-quick) ease-(--ease-out) motion-reduce:transition-none ${pressed ? "bg-accent scale-100" : "bg-rule scale-[0.72]"}`}
      />
      <span className="relative truncate">
        {skill ?? "Every skill"}
        <span className="sr-only">
          {skill === null ? ` in ${repo}` : ` from ${repo}`}
        </span>
      </span>
    </button>
  );
};

interface RepoRowProps {
  group: SkillGroup;
  on: readonly SkillRef[];
  onToggle: (ref: SkillRef) => void;
}

const RepoRow = ({ group, on, onToggle }: RepoRowProps) => {
  const whole = group.refs.find((ref) => skillOf(ref) === null);
  const wholeOn = whole !== undefined && on.some((ref) => sameRef(ref, whole));
  const single = group.refs.filter((ref) => skillOf(ref) !== null);
  const chosen = single.filter((ref) => covers(on, ref)).length;

  return (
    <li className="grid grid-cols-1 gap-x-4 gap-y-2 px-3.5 py-2.5 @xl:grid-cols-[15rem_minmax(0,1fr)]">
      <span className="text-nav flex h-6.5 min-w-0 items-center gap-2">
        <OwnerPicture
          lit={group.refs.some((ref) => covers(on, ref))}
          owner={group.owner}
        />
        <span className="flex min-w-0">
          <span className="text-soft truncate">{`${group.owner}/`}</span>
          <span className="text-ink max-w-full shrink-0 truncate">
            {group.repo.slice(group.owner.length + 1)}
          </span>
        </span>
        {single.length > 1 ? (
          <span className="text-muted ml-auto pl-2 text-xs whitespace-nowrap tabular-nums">
            {chosen} of {single.length}
            <span className="sr-only"> skills chosen</span>
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 flex-wrap gap-1.5">
        {group.refs.map((ref) => (
          <Toggle
            covered={wholeOn && skillOf(ref) !== null}
            key={ref}
            on={on.some((other) => sameRef(other, ref))}
            onToggle={() => {
              onToggle(ref);
            }}
            refOf={ref}
            repo={group.repo}
          />
        ))}
      </span>
    </li>
  );
};

interface SkillsProps {
  /** The refs the fleet's machines report, which the section offers. */
  fleet: readonly SkillRef[];
  /** Whether a framed panel already names the section, so its legend is heard and not shown. */
  framed?: boolean;
  on: readonly SkillRef[];
  onToggle: (ref: SkillRef) => void;
  /** The refs the form started with, whose rows come first and stay while they are unticked. */
  started: readonly SkillRef[];
}

/**
 * The Skills section of Setup and of Add a machine: one panel with a field that finds skills, then
 * a row per repo, from the refs the form started with, the refs the fleet reports and the refs
 * found in the field. A found ref keeps its row while it is unticked, until the page reloads. Each
 * row has the owner's GitHub picture, in colour only while one of the repo's skills is ticked, how
 * many of the repo's skills are ticked when it has several, and a toggle per ref.
 */
export const Skills = ({
  fleet,
  framed = false,
  on,
  onToggle,
  started,
}: SkillsProps) => {
  const [found, setFound] = useState<readonly SkillRef[]>([]);
  const groups = skillGroups(started, fleet, [...found, ...on]);

  return (
    <fieldset className="@container">
      <legend className={framed ? "sr-only" : "text-nav text-soft mb-2"}>
        Skills
      </legend>
      <div className={`${PANEL} divide-rule-half divide-y`}>
        <SkillSearch
          on={on}
          onAdd={(ref) => {
            setFound((was) => [...was, ref]);
            onToggle(ref);
          }}
        />
        {groups.length === 0 ? (
          <p className="text-nav text-soft px-3.5 py-3">
            No machine has chosen a skill yet. Find one above.
          </p>
        ) : (
          <ul className="divide-rule-half divide-y">
            {groups.map((group) => (
              <RepoRow
                group={group}
                key={group.repo}
                on={on}
                onToggle={onToggle}
              />
            ))}
          </ul>
        )}
      </div>
    </fieldset>
  );
};
