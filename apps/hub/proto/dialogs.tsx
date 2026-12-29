"use client";
import { useEffect, useState } from "react";

import { DotDialog } from "@/components/dotfiles-dialog";
import { Input } from "@/components/form";
import { ACTION, BusyLabel, Choice, PANEL, PRIMARY } from "@/components/frame";
import { ToolSearch } from "@/components/list";
import { Clipped } from "@/components/popover";
import { Ticked } from "@/components/setup-tick";
import { useOneStop } from "@/components/setup-things";

import { dialogs } from "./dialogs-store";
import { Finder } from "./finder";
import { SkillAbout } from "./parts";
import { groupsOf, listed, many, nameSource, useShelf } from "./store";

const REF = /^[\w.-]+\/[\w.-]+$/u;

/** Asks for the repo a skill came from, and looks there before it takes the name. */
const NameRepo = ({ names }: { names: readonly string[] }) => {
  const [repo, setRepo] = useState("");
  const [phase, setPhase] = useState<"asked" | "looking" | "same" | "wrong">("asked");
  const called = names.length === 1 ? (names[0] ?? "") : many(names.length, "skill");

  useEffect(() => {
    if (phase !== "looking") {
      return;
    }
    const timer = setTimeout(() => setPhase("same"), 900);
    return () => clearTimeout(timer);
  }, [phase]);

  const go = () => {
    if (phase === "same") {
      nameSource(names, repo.trim());
      dialogs.close();
    } else if (phase !== "looking") {
      setPhase(REF.test(repo.trim()) ? "looking" : "wrong");
    }
  };

  return (
    <DotDialog
      foot={
        <button aria-busy={phase === "looking"} aria-disabled={phase === "looking"} className={PRIMARY} onClick={go} type="button">
          <BusyLabel busy={phase === "looking"} idle={phase === "same" ? "Use this repo" : "Look there"} working="Looking…" />
        </button>
      }
      onClose={dialogs.close}
      title={`Name the repo of ${called}`}
    >
      <form
        className="flex flex-col gap-3 px-4 pt-2 pb-4"
        onSubmit={(event) => {
          event.preventDefault();
          go();
        }}
      >
        <Input
          hint="Where its files are kept on GitHub. devbox looks there first, and changes nothing until you say so."
          id="name-repo"
          label="Repo"
          onChange={(value) => {
            setRepo(value);
            setPhase("asked");
          }}
          placeholder="owner/repo"
          problem={phase === "wrong" ? "Write it as owner/repo, such as northlake/agent-skills." : undefined}
          shown
          value={repo}
        />
        <p aria-live="polite" className="min-h-10 text-sm leading-normal wrap-anywhere">
          {phase === "same" ? `${repo.trim()} has ${called}, and it is the same, file for file. Any machine can get it from there now.` : null}
        </p>
      </form>
    </DotDialog>
  );
};

const WHO = [
  { key: "private", label: "Private" },
  { key: "public", label: "Public" },
] as const;

/** Puts skills that have no repo in one of the person's own, from the machine that has them. */
const MakeRepo = ({ names }: { names: readonly string[] }) => {
  const { skills } = useShelf();
  const loose = skills.filter(({ broken, on, source }) => source === null && broken === undefined && on.desk !== undefined);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(names));
  const [query, setQuery] = useState("");
  const [repo, setRepo] = useState("my-skills");
  const [who, setWho] = useState<"private" | "public">("private");
  const groups = groupsOf(loose.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()))).loose;
  const { onKeyDownCapture, stopAt } = useOneStop(groups.flatMap(({ skills: each }) => each.map(({ name }) => name)));

  const flip = (each: readonly string[], isOn: boolean) => {
    const next = new Set(ticked);
    for (const name of each) {
      if (isOn) {
        next.add(name);
      } else {
        next.delete(name);
      }
    }
    setTicked(next);
  };

  return (
    <DotDialog
      foot={
        <button
          aria-disabled={ticked.size === 0}
          className={PRIMARY}
          onClick={() => {
            if (ticked.size > 0) {
              nameSource([...ticked], `made-up-user/${repo}`);
              dialogs.close();
            }
          }}
          type="button"
        >
          {ticked.size === 0 ? "Make the repo" : `Make it with ${many(ticked.size, "skill")}`}
        </button>
      }
      onClose={dialogs.close}
      staysBeside
      title="Make a repo of skills with no source"
    >
      <div className="flex min-h-0 flex-col gap-3 px-4 pt-2 pb-4 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-[1_1_12rem] [&_p]:hidden">
            <Input gives id="repo-name" label="A new repo of made-up-user" onChange={setRepo} placeholder="my-skills" problem={undefined} shown={false} value={repo} />
          </div>
          <Choice className="text-sm" label="Who can read it" onChoose={setWho} options={WHO} value={who} />
        </div>
        <p className="text-muted text-xs leading-normal">
          desk makes it with its own GitHub sign-in and sends the files there. The hub sees the names, never the files. desk looks for keys and tokens in them first, and stops if it finds one.
          {who === "public" ? <span className="text-fg"> Anybody will be able to read them.</span> : null}
        </p>
        <div className="flex items-center gap-3">
          <ToolSearch label="Find a skill" onChange={setQuery} value={query} />
          <span className="text-muted ml-auto shrink-0 text-xs tabular-nums">{`${ticked.size} of ${loose.length}`}</span>
        </div>
        <div className={`${PANEL} h-[min(20rem,40dvh)] min-h-33 overflow-y-auto overscroll-contain`} onKeyDownCapture={onKeyDownCapture}>
          {groups.map(({ key, label, skills: each }) => {
            const all = each.every(({ name }) => ticked.has(name));
            return (
              <section aria-label={label} className="border-line not-first:border-t" key={key}>
                <h3 className="text-muted bg-surface sticky top-0 z-1 flex h-8 items-center gap-2 px-3 text-xs">
                  {label}
                  <span className="tabular-nums">{each.length}</span>
                  <button className="hover:text-fg ml-auto h-8 cursor-pointer" onClick={() => flip(each.map(({ name }) => name), !all)} type="button">
                    {all ? "Untick all" : "Tick all"}
                  </button>
                </h3>
                <ul className="grid grid-cols-1 sm:grid-cols-2">
                  {each.map(({ name }) => (
                    <li className="flex min-w-0" key={name}>
                      <Ticked className="min-h-9 w-full gap-2 px-3 pointer-coarse:min-h-11" isOn={ticked.has(name)} onToggle={() => flip([name], !ticked.has(name))} stop={stopAt(name)}>
                        <Clipped>{name}</Clipped>
                      </Ticked>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </DotDialog>
  );
};

const OneSkill = ({ name }: { name: string }) => {
  const { skills } = useShelf();
  const skill = skills.find((each) => each.name === name);
  return (
    <DotDialog foot={<button className={ACTION} onClick={dialogs.close} type="button">Done</button>} onClose={dialogs.close} title={name}>
      <div className="min-h-0 overflow-y-auto px-4 pt-1 pb-4">{skill === undefined ? <p className="text-muted text-sm">It is on no machine now.</p> : <SkillAbout isTitled={false} skill={skill} />}</div>
    </DotDialog>
  );
};

/** The questions over the page, and the line that says what was just done. */
export const Dialogs = () => {
  const open = dialogs.use();
  const { said } = useShelf();
  return (
    <>
      {open.map((each, index) => {
        const key = `${index}:${each.kind}`;
        switch (each.kind) {
          case "find": return <Finder key={key} to={each.to} />;
          case "name": return <NameRepo key={key} names={each.names} />;
          case "repo": return <MakeRepo key={key} names={each.names} />;
          case "skill": return <OneSkill key={key} name={each.name} />;
        }
      })}
      <output className={`edge rounded-panel fixed right-4 bottom-4 z-50 max-w-[min(26rem,calc(100vw-2rem))] px-4 py-3 text-sm leading-normal wrap-anywhere [--fill:var(--surface)] ${said === null ? "hidden" : "transition-opacity duration-(--speed-enter) starting:opacity-0"}`}>{said}</output>
    </>
  );
};
void listed;
