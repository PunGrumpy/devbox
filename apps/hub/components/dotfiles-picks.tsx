"use client";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useMemo, useState } from "react";

import { ADD, TAKE_OFF } from "@/components/dotfiles-head";
import { PANEL, POPUP, POPUP_ITEM, Section } from "@/components/frame";
import { CloseIcon, PlusIcon } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { EntryTile } from "@/components/market-tile";
import { SkillSearch } from "@/components/skill-search";
import { changeList } from "@/lib/dotfiles-editing";
import type { Editing } from "@/lib/dotfiles-editing";
import { keepFocusNear } from "@/lib/focus-near";
import type { Machine } from "@/lib/machines";
import { AGENTS, TOOLS } from "@/lib/recipe";
import type { AgentId, ToolId } from "@/lib/recipe";
import { fleetSkills } from "@/lib/setup";
import {
  covers,
  normalizeRefs,
  refsOf,
  refWords,
  repoOf,
  skillOf,
} from "@/lib/skills";
import type { SkillRef } from "@/lib/skills";

import { MAX_SKILLS, visible } from "../../../packages/machine/src/dotfiles";

type Listed = readonly {
  readonly id: AgentId | ToolId;
  readonly name: string;
  readonly why: string;
}[];

const LISTS = {
  agents: { all: AGENTS, none: "No agents", title: "Agents" },
  tools: { all: TOOLS, none: "No tools", title: "Tools" },
} as const satisfies Record<
  "agents" | "tools",
  { all: Listed; none: string; title: string }
>;

interface NamedListProps {
  editing: Editing;
  of: keyof typeof LISTS;
}

const NamedList = ({ editing, of }: NamedListProps) => {
  const { none, title } = LISTS[of];
  const all: Listed = LISTS[of].all;
  const own = editing.content[of];
  const has = new Set(own);
  const left = all.filter(({ id }) => !has.has(id));

  return (
    <Section
      action={
        editing.canChange && left.length > 0 ? (
          <Menu>
            <MenuTrigger aria-label={`Add to ${title}`} className={ADD}>
              <PlusIcon />
              Add
            </MenuTrigger>
            <MenuContent
              align="end"
              className={`${POPUP} outline-none`}
              sideOffset={4}
            >
              {left.map(({ id, name }) => (
                <MenuItem
                  className={`${POPUP_ITEM} h-9 grid-cols-[auto_minmax(0,1fr)]`}
                  key={id}
                  onSelect={() => {
                    changeList(editing, of, [...own, id]);
                  }}
                  value={id}
                >
                  <EntryTile id={id} size={20} />
                  {name}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        ) : undefined
      }
      title={title}
    >
      <ul className={`${PANEL} divide-line divide-y text-sm`}>
        {own.length === 0 ? (
          <li className="text-muted flex min-h-11 items-center px-3">{none}</li>
        ) : null}
        {own.map((word) => {
          const known = all.find(({ id }) => id === word);
          const name = known?.name ?? visible(word);

          return (
            <li
              className="dot-row flex min-h-11 min-w-0 items-center gap-3 px-3 py-2"
              key={word}
            >
              {known === undefined ? null : (
                <EntryTile id={known.id} size={28} />
              )}
              <span className="font-heading min-w-0 flex-1 truncate">
                {name}
              </span>
              {editing.canChange ? (
                <button
                  aria-label={`Take off ${name}`}
                  className={TAKE_OFF}
                  onClick={({ currentTarget }) => {
                    keepFocusNear(currentTarget.closest("li"));
                    changeList(
                      editing,
                      of,
                      own.filter((each) => each !== word)
                    );
                  }}
                  type="button"
                >
                  <CloseIcon className="size-3" />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
};

const SkillWords = ({ skill }: { skill: SkillRef }) => (
  <span className="flex min-w-0 flex-1 flex-col">
    <span className="font-heading truncate">
      {skillOf(skill) ?? "Every skill"}
    </span>
    <span className="text-muted truncate text-xs">{repoOf(skill)}</span>
  </span>
);

const FIRST_SKILLS = 8;
const MOST_IDEAS = 4;

const ideasOf = (fleet: readonly SkillRef[], own: readonly SkillRef[]) =>
  normalizeRefs(fleet)
    .filter((ref) => !covers(own, ref))
    .slice(0, MOST_IDEAS);

interface SkillsProps {
  editing: Editing;
  fleet: readonly SkillRef[];
}

const Skills = ({ editing, fleet }: SkillsProps) => {
  const [isWhole, setIsWhole] = useState(false);
  const own = refsOf(editing.content.skills);
  const ideas = editing.canChange ? ideasOf(fleet, own) : [];
  const shown = isWhole ? own : own.slice(0, FIRST_SKILLS);
  const isFull = own.length >= MAX_SKILLS;

  if (!editing.canChange && own.length === 0) {
    return null;
  }

  const add = (ref: SkillRef) => {
    changeList(editing, "skills", normalizeRefs([...own, ref]));
  };

  return (
    <Section count={own.length === 0 ? undefined : own.length} title="Skills">
      <div className={`${PANEL} divide-line divide-y text-sm`}>
        {editing.canChange && !isFull ? (
          <SkillSearch on={own} onAdd={add} />
        ) : null}
        {isFull ? (
          <p className="text-muted px-3 py-3">
            {`A set holds ${MAX_SKILLS} skills at most.`}
          </p>
        ) : null}
        {own.length === 0 ? null : (
          <ul className="dot-pairs">
            {shown.map((ref) => (
              <li
                className="dot-row flex min-h-12 min-w-0 items-center gap-3 px-3 py-1"
                key={ref}
              >
                <SkillWords skill={ref} />
                {editing.canChange ? (
                  <button
                    aria-label={`Take off ${refWords(ref)}`}
                    className={TAKE_OFF}
                    onClick={({ currentTarget }) => {
                      keepFocusNear(currentTarget.closest("li"));
                      changeList(
                        editing,
                        "skills",
                        own.filter((each) => each !== ref)
                      );
                    }}
                    type="button"
                  >
                    <CloseIcon className="size-3" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {own.length > FIRST_SKILLS ? (
          <p className="px-3 py-2">
            <button
              aria-expanded={isWhole}
              className={TEXT_LINK}
              onClick={() => {
                setIsWhole(!isWhole);
              }}
              type="button"
            >
              {isWhole ? "Show fewer" : `Show all ${own.length}`}
            </button>
          </p>
        ) : null}
      </div>
      {ideas.length === 0 || isFull ? null : (
        <div className="mt-4 text-sm">
          <h3 className="text-muted mb-2">On your machines already</h3>
          <ul className={`${PANEL} dot-pairs`}>
            {ideas.map((ref) => (
              <li
                className="flex min-h-12 min-w-0 items-center gap-3 py-1 pl-3"
                key={ref}
              >
                <SkillWords skill={ref} />
                <button
                  aria-label={`Add ${refWords(ref)}`}
                  className={`${ADD} px-3`}
                  onClick={({ currentTarget }) => {
                    keepFocusNear(currentTarget.closest("li"));
                    add(ref);
                  }}
                  type="button"
                >
                  Add
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
};

interface PicksProps {
  editing: Editing;
  machines: readonly Machine[];
}

/**
 * The agents, the tools and the skills a set adds to a machine. The skills the hub's machines have
 * already are shown to pick from, and nobody gets one without asking.
 */
export const Picks = ({ editing, machines }: PicksProps) => {
  const fleet = useMemo(() => fleetSkills(machines), [machines]);

  return (
    <>
      <div className="grid min-w-0 gap-x-4 gap-y-8 @lg:grid-cols-2">
        <NamedList editing={editing} of="agents" />
        <NamedList editing={editing} of="tools" />
      </div>
      <Skills editing={editing} fleet={fleet} />
    </>
  );
};
