import { CopyLink } from "@/components/copy";
import { Section, UNDERLINED_LINK } from "@/components/frame";
import type { Machine } from "@/lib/machines";
import { releaseOf, T3OS_UPDATE, t3osOf } from "@/lib/t3os";

interface T3osSectionProps {
  /** The newest t3os, or null while the hub does not know it. */
  latest: string | null;
  machine: Machine;
  now: number;
}

/**
 * The t3os a machine runs, the newest one, and what its own check found. The hub updates none:
 * t3os does that with its owner's yes, through an agent on the machine, so this says how.
 */
export const T3osSection = ({ latest, machine, now }: T3osSectionProps) => {
  const t3os = t3osOf(machine, latest, now);

  if (t3os === null) {
    return null;
  }

  const { checks, more, newer, said, standing } = t3os;

  return (
    <Section
      action={
        <span className="text-muted text-sm tabular-nums">{standing}</span>
      }
      title="t3os"
    >
      {newer === null ? null : (
        <p className="mb-2 text-sm leading-normal">
          <a
            className={`${UNDERLINED_LINK} tabular-nums`}
            href={releaseOf(newer)}
            rel="noreferrer"
            target="_blank"
          >
            {`t3os ${newer}`}
          </a>
          {" is out. To get it, tell an agent on the machine: "}
          <CopyLink text={T3OS_UPDATE} />
        </p>
      )}
      <p className="text-muted text-sm leading-normal tabular-nums">{said}</p>
      {checks.length === 0 ? null : (
        <ul className="mt-2 flex flex-col gap-3">
          {checks.map(({ check, detail, label, state }) => (
            <li
              className="flex items-baseline justify-between gap-4 text-sm"
              key={check}
            >
              <span className="flex min-w-0 flex-col">
                <span className="leading-normal wrap-anywhere">{label}</span>
                {detail === "" ? null : (
                  <span className="text-muted text-xs leading-normal wrap-anywhere">
                    {detail}
                  </span>
                )}
              </span>
              <span className="text-muted shrink-0">{state}</span>
            </li>
          ))}
        </ul>
      )}
      {more === 0 ? null : (
        <p className="text-muted mt-3 text-sm leading-normal">
          {`And ${more} more. Run t3os doctor on the machine to see them all.`}
        </p>
      )}
    </Section>
  );
};
