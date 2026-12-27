"use client";

import { use } from "react";
import type { PropsWithChildren } from "react";

import { EmptyCard } from "@/components/frame";
import { RoleContext } from "@/lib/my-role";
import { leastFor, roleSentence } from "@/lib/roles";
import type { Ask } from "@/lib/roles";

interface RoleTextProps {
  ask: Ask;
  fields?: Parameters<typeof leastFor>[1];
  /** What takes the role, such as `Setting up a project`. */
  what: string;
}

export const RoleText = ({ ask, fields, what }: RoleTextProps) => {
  const role = use(RoleContext);

  return role === null ? null : roleSentence(what, leastFor(ask, fields), role);
};

export const RoleNote = ({
  children,
  ...text
}: PropsWithChildren<RoleTextProps>) => (
  <EmptyCard>
    <span className="max-w-(--measure)">
      <RoleText {...text} /> {children}
    </span>
  </EmptyCard>
);
