"use client";

import { useId, useRef, useState } from "react";
import type { Ref } from "react";

import { hub } from "@/components/has-hub";
import { isSamePlace } from "@/components/use-links";
import type { Links, Pressed } from "@/components/use-links";
import { countText } from "@/lib/count";
import type { PressedFor } from "@/lib/link-words";
import type { LinkLine } from "@/lib/skill-link";

export type { Links } from "@/components/use-links";

const FEW_ACCOUNTS = 3;

const linkLabel = ({ account, skill }: PressedFor, count: number) => {
  if (skill !== null) {
    return account === null ? `Link for all ${countText(count)}` : "Link";
  }

  if (account !== null) {
    return `Link ${countText(count)}`;
  }

  return count === 1 ? "Link it" : `Link all ${countText(count)}`;
};

const backLabel = ({ account, skill }: PressedFor, count: number) => {
  if (skill !== null) {
    return account === null && count > 1
      ? `Take back from all ${countText(count)}`
      : "Take back";
  }

  return account === null && count > 1
    ? `Take back all ${countText(count)}`
    : `Take back ${countText(count)}`;
};

interface LinkButtonProps extends Pick<Pressed, "act"> {
  count: number;
  links: Links;
  of: PressedFor;
  ref?: Ref<HTMLButtonElement>;
  who: string | null;
}

const LinkButton = ({ act, count, links, of, ref, who }: LinkButtonProps) => {
  const { BusyLabel, SMALL_ACTION } = hub();
  const { can, onPress, sending } = links;

  const isBusy =
    sending !== null && sending.act === act && isSamePlace(sending, of);

  const isOff = sending !== null || can !== "now";
  const isLink = act === "link";

  return (
    <button
      aria-busy={isBusy}
      aria-disabled={isOff}
      className={SMALL_ACTION}
      onClick={({ detail }) => {
        if (!isOff && detail < 2) {
          onPress({ ...of, act });
        }
      }}
      onKeyDown={(event) => {
        if (event.repeat && event.key === "Enter") {
          event.preventDefault();
        }
      }}
      ref={ref}
      type="button"
    >
      <BusyLabel
        busy={isBusy}
        idle={isLink ? linkLabel(of, count) : backLabel(of, count)}
        working={isLink ? "Linking…" : "Taking back…"}
      />
      {who === null ? null : (
        <span className="sr-only">{` ${isLink ? "for" : "from"} ${who}`}</span>
      )}
    </button>
  );
};

interface LinkActProps extends Omit<LinkButtonProps, "act" | "ref"> {
  /** How many a press linked, which another takes back. */
  linked: number;
}

/**
 * The button that links, and that takes back in its place once there is nothing left to link, so
 * what had the focus keeps it. Where there is some of both it has both.
 */
export const LinkAct = ({ count, linked, of, ...rest }: LinkActProps) => {
  const { FocusNext } = hub();
  const main = useRef<HTMLButtonElement>(null);
  const hasBoth = count > 0 && linked > 0;

  return count + linked === 0 ? null : (
    <span className="flex max-w-full flex-wrap items-center justify-end gap-2">
      <FocusNext away={hasBoth} next={main} />
      {hasBoth ? (
        <LinkButton act="unlink" count={linked} of={of} {...rest} />
      ) : null}
      <LinkButton
        act={count > 0 ? "link" : "unlink"}
        count={count > 0 ? count : linked}
        key="main"
        of={of}
        ref={main}
        {...rest}
      />
    </span>
  );
};

interface LinkSaidProps {
  className?: string;
  links: Links;
  of: PressedFor;
  who?: string;
}

/** What came of the press of one place, read out where it comes. */
export const LinkSaid = ({ className = "", links, of, who }: LinkSaidProps) => {
  const said = links.answers.find((each) => isSamePlace(each.of, of));

  return (
    <span
      aria-live="polite"
      className={`${className} ${said?.isRefused === true ? "text-fg" : ""}`}
    >
      {said === undefined || who === undefined ? null : (
        <span className="sr-only">{`${who}: `}</span>
      )}
      {said?.words}
    </span>
  );
};

interface LinkLinesProps {
  label: string;
  lines: readonly LinkLine[];
  links: Links;
  /** The one skill they are for, or null for each that an account misses. */
  skill: string | null;
}

/** A line for each account that a press can do something for. */
export const LinkLines = ({ label, lines, links, skill }: LinkLinesProps) => {
  const { Clipped, ShowAll, SMALL_ACTION } = hub();
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const first = lines.slice(0, FEW_ACCOUNTS);

  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <ul
        aria-label={label}
        className="border-line w-full border-l pl-3"
        id={id}
      >
        {(isOpen ? lines : first).map((line) => {
          const of = { account: line.id, skill };

          return (
            <li
              className="flex min-h-9 flex-wrap items-center justify-end gap-x-4 py-1 text-sm"
              key={line.id}
            >
              <bdi className="min-w-0 flex-[1_1_6rem]">
                <Clipped>{line.name}</Clipped>
              </bdi>{" "}
              <span className="text-muted min-w-0 leading-normal wrap-anywhere max-sm:order-last max-sm:basis-full">
                <LinkSaid links={links} of={of} who={line.name} />
              </span>{" "}
              <LinkAct
                count={line.count}
                linked={line.linked}
                links={links}
                of={of}
                who={line.name}
              />
            </li>
          );
        })}
      </ul>
      <ShowAll
        className={SMALL_ACTION}
        list={id}
        toggle={{
          isOpen,
          all: lines.length,
          first: first.length,
          onOpen: setIsOpen,
        }}
        what="accounts"
      />
    </div>
  );
};
