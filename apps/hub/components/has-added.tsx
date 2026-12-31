"use client";

import { useId, useState } from "react";

import { hub } from "@/components/has-hub";
import { LinkAct, LinkSaid } from "@/components/has-link";
import type { Links } from "@/components/has-link";
import { LINE_OF_FACT } from "@/components/has-parts";
import { useNews, useSkills } from "@/components/has-skills";
import { useLinks } from "@/components/use-links";
import type { Machine } from "@/lib/machines";
import { linkWayOf } from "@/lib/skill-link";
import type { SkillRef } from "@/lib/skills";
import { addedSkills } from "@/lib/skills-added";
import { namesIn } from "@/lib/skills-here";

const FEW = 3;

interface AddedProps {
  machine: Machine;
  refs: readonly SkillRef[];
}

/**
 * Which accounts of a machine do not see the skills that were added to it by `refs`, each with the
 * press that links it for them. Shows nothing until the machine has them, or where all see them.
 */
export const Added = ({ machine, refs }: AddedProps) => {
  const { ShowAll, SMALL_ACTION } = hub();
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const asked = useSkills(machine.name, true);
  const { answers, press, sending } = useLinks(machine.name, asked.refresh);

  useNews(asked, true, machine.skills?.rev ?? null);

  const list = asked.rows?.list ?? null;

  if (asked.rows === null || list === null) {
    return null;
  }

  const names = namesIn(list, machine);
  const rows = addedSkills(list, names, refs, machine);
  const { can, said } = linkWayOf(asked.rows, machine);

  const links = {
    answers,
    can,
    sending,
    onPress: (pressed) => {
      void press(list, names, pressed);
    },
  } satisfies Links;

  return rows.length === 0 ? null : (
    <div className="border-line border-t">
      <output className="sr-only">
        Not every account sees what was added.
      </output>
      <ul
        aria-label="Who does not see what was added"
        className="divide-line divide-y"
        id={id}
      >
        {(isOpen ? rows : rows.slice(0, FEW)).map(
          ({ count, linked, name, why, words }) => {
            const of = { account: null, skill: name };

            return (
              <li className={LINE_OF_FACT} key={name}>
                <span className="min-w-0 flex-[1_1_16rem] leading-normal wrap-anywhere">
                  {words} <span className="text-muted">{why ?? said?.why}</span>
                  <LinkSaid
                    className="block empty:hidden"
                    links={links}
                    of={of}
                  />
                </span>
                {can === "no" ? null : (
                  <LinkAct
                    count={count}
                    linked={linked}
                    links={links}
                    of={of}
                    who={null}
                  />
                )}
              </li>
            );
          }
        )}
      </ul>
      <ShowAll
        className={`${SMALL_ACTION} mx-4 mb-3`}
        list={id}
        toggle={{
          isOpen,
          all: rows.length,
          first: Math.min(FEW, rows.length),
          onOpen: setIsOpen,
        }}
        what="skills"
      />
    </div>
  );
};
