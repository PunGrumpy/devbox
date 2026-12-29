"use client";
import { useState } from "react";

import { SystemMark } from "@/components/brand";
import { Step } from "@/components/form";
import { SMALL_ACTION } from "@/components/frame";
import { CloseIcon } from "@/components/icons";
import { Logo } from "@/components/logo";
import { Pick, PickList } from "@/components/pick-list";
import { Clipped } from "@/components/popover";
import type { Machine } from "@/lib/machines";

import { PLACES } from "./data";
import type { MachineId } from "./data";
import { dialogs } from "./dialogs-store";
import { newMachine } from "./new-store";
import type { Chosen } from "./new-store";
import { AddButton } from "./pages";
import { Face } from "./parts";
import { listed, many, useShelf } from "./store";

let from: MachineId | null = null;

const useLike = () => {
  const { skills, things } = useShelf();
  return (id: MachineId) => [
    ...things[id].map<Chosen>(({ id: thing, kind, name }) => ({ about: "", id: thing, key: `${kind}:${thing}`, kind, name, source: null })),
    ...skills.filter(({ on, source }) => source !== null && on[id] !== undefined).map<Chosen>(({ about, name, source }) => ({ about: about ?? "", id: name, key: `skill:${name}`, kind: "skill", name, source })),
  ];
};

const countsOf = (chosen: readonly Chosen[]) =>
  (["agent", "app", "tool", "skill"] as const).flatMap((kind) => {
    const count = chosen.filter((each) => each.kind === kind).length;
    return count === 0 ? [] : [many(count, kind)];
  });

/** The first step: nothing, or what a machine of yours has. */
export const StartStep = ({ machines }: { machines: readonly Machine[] }) => {
  const [like, setLike] = useState<MachineId | null>(from);
  const spec = useLike();
  const pick = (id: MachineId | null) => {
    from = id;
    setLike(id);
    newMachine.set(id === null ? [] : spec(id));
  };
  return (
    <Step number={1} title="Start from">
      <PickList>
        <Pick on={like === null} onToggle={() => pick(null)}>
          <span>Nothing</span>
          <span className="text-muted text-xs">Only devbox. It shows here and gives you a terminal.</span>
        </Pick>
        {machines
          .filter(({ name }) => PLACES.some(({ id, state }) => id === name && state !== "old"))
          .map((machine) => (
            <Pick key={machine.name} on={like === machine.name} onToggle={() => pick(machine.name as MachineId)}>
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="flex self-center"><SystemMark machine={machine} /></span>
                <Clipped>{machine.name}</Clipped>
              </span>
              <span className="text-muted text-xs">{listed(countsOf(spec(machine.name as MachineId)))}</span>
            </Pick>
          ))}
      </PickList>
    </Step>
  );
};

const TITLE = { agent: "Agents", app: "Apps", skill: "Skills", tool: "Tools" } as const;
const FEW = 8;

/** What the new machine gets: what was chosen, and nothing before that. */
export const NewGets = () => {
  const chosen = newMachine.use();
  const { skills } = useShelf();
  const [whole, setWhole] = useState(false);
  const loose = from === null ? 0 : skills.filter(({ broken, on, source }) => source === null && broken === undefined && on[from as MachineId] !== undefined).length;
  return (
    <div className="border-line flex flex-col gap-3 border-t px-4 py-4 text-sm">
      <div className="flex min-h-8 items-center gap-4">
        <p className="min-w-0 flex-1 leading-normal">
          {chosen.length === 0 ? (
            <>Nothing chosen. <span className="text-muted">You can add an agent, an app, a tool or a skill now, or on any day after.</span></>
          ) : (
            <>Gets {listed(countsOf(chosen))}.</>
          )}
        </p>
        <AddButton to="new" />
      </div>
      {(["agent", "app", "tool", "skill"] as const).map((kind) => {
        const each = chosen.filter((one) => one.kind === kind);
        const cut = kind === "skill" && !whole ? each.slice(0, FEW) : each;
        return each.length === 0 ? null : (
          <div className="grid grid-cols-[4rem_minmax(0,1fr)] items-start gap-3" key={kind}>
            <span className="text-muted pt-1 text-xs">{TITLE[kind]}</span>
            <ul className="flex min-w-0 flex-wrap gap-2">
              {cut.map(({ id, key, name, source }) => (
                <li className="rounded-chip bg-fg/4 flex h-7 max-w-full min-w-0 items-center gap-2 pl-2 text-sm" key={key}>
                  {kind === "skill" ? <Face source={source} /> : <Logo fit id={id} name={name} size={14} />}
                  <Clipped>{name}</Clipped>
                  <button aria-label={`Leave ${name} out`} className="text-muted hover:text-fg relative grid size-7 shrink-0 cursor-pointer place-items-center pointer-coarse:after:absolute pointer-coarse:after:-inset-2" onClick={() => newMachine.drop(key)} type="button">
                    <CloseIcon className="size-2.5" />
                  </button>
                </li>
              ))}
              {cut.length === each.length ? null : (
                <li><button className="text-muted hover:text-fg h-7 cursor-pointer px-2 text-xs" onClick={() => setWhole(true)} type="button">{`${each.length - cut.length} more`}</button></li>
              )}
            </ul>
          </div>
        );
      })}
      {from === null || loose === 0 ? null : (
        <div className="rounded-panel bg-fg/4 flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
          <p className="text-muted min-w-0 flex-[1_1_14rem] leading-normal"><span className="text-fg">{`${many(loose, "skill")} of ${from} do not come.`}</span> No machine knows their repo.</p>
          <button className={SMALL_ACTION} onClick={() => dialogs.open({ kind: "repo", names: skills.filter(({ on, source }) => source === null && on.desk !== undefined).map(({ name }) => name) })} type="button">Make a repo of them</button>
        </div>
      )}
    </div>
  );
};
