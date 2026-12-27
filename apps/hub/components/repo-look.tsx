"use client";

import { useEffect, useEffectEvent, useState } from "react";

import { UNDERLINED_LINK } from "@/components/frame";
import { RunMark, SeverityMark } from "@/components/mark";
import { takesRepo } from "@/lib/project-spec";
import { isOnlyOwner, isSshRepo, namesRepo } from "@/lib/repo";
import type { RepoAddress } from "@/lib/repo";
import { LOOK_PAUSE_MS, lookAt } from "@/lib/repo-look";
import type { RepoLook, RepoSaid } from "@/lib/repo-look";
import { markSignedOut } from "@/lib/store";

const DOCKERFILE_DOCS =
  "https://docs.docker.com/get-started/docker-concepts/building-images/writing-a-dockerfile/";

type Seen = Exclude<RepoLook, { kind: "signed-out" }>;

interface Looking extends RepoAddress {
  /** Runs once an address is one to go on with: with what its repo said, or null where nothing did. */
  onSettled: (said: RepoSaid | null) => void;
}

/**
 * Looks at the public repo at an address once typing pauses, and again when the address or the branch
 * changes. `seen` is null until this address has an answer. It asks only about what a machine would
 * take, so an address with a login in it, or an empty one, goes nowhere.
 */
export const useRepoLook = ({ branch, onSettled, url }: Looking) => {
  const [turn, setTurn] = useState(0);

  const [last, setLast] = useState<{
    readonly key: string;
    readonly seen: Seen;
  } | null>(null);

  const goesOn = takesRepo({ url, branch: null }) && !isOnlyOwner(url);

  const asks =
    goesOn && takesRepo({ branch, url }) && namesRepo(url) && !isSshRepo(url);

  const key = JSON.stringify([url, branch, turn]);
  const tell = useEffectEvent(onSettled);

  useEffect(() => {
    const left = new AbortController();

    const leave = () => {
      left.abort();
    };

    if (!goesOn) {
      return leave;
    }

    const look = async () => {
      if (!asks) {
        tell(null);

        return;
      }

      const seen = await lookAt({ branch, url }, left.signal);

      if (left.signal.aborted) {
        return;
      }

      if (seen.kind === "signed-out") {
        markSignedOut();

        return;
      }

      setLast({ key, seen });
      tell(seen.kind === "read" ? seen.said : null);
    };

    const timer = setTimeout(() => {
      void look();
    }, LOOK_PAUSE_MS);

    return () => {
      clearTimeout(timer);
      leave();
    };
  }, [asks, branch, goesOn, key, url]);

  const seen = asks && last?.key === key ? last.seen : null;

  return {
    again: () => {
      setTurn(turn + 1);
    },
    reading: asks && seen === null,
    seen,
  };
};

const LINK = `${UNDERLINED_LINK} cursor-pointer`;

export type Look = ReturnType<typeof useRepoLook>;

interface RepoStatusProps {
  look: Look;
  onPrivate: () => void;
  url: string;
}

/** What the page found at the repo's address, under its field, and what to do where a deploy would fail. */
export const RepoStatus = ({ look, onPrivate, url }: RepoStatusProps) => {
  const { again, reading, seen } = look;

  if (isSshRepo(url)) {
    return "A private repo needs a deploy key. The next page shows it, and where to add it.";
  }

  if (reading) {
    return (
      <span className="flex items-center gap-2">
        <RunMark status="running" />
        Reading the repo…
      </span>
    );
  }

  if (seen === null) {
    return "A public one on GitHub fills in the rest.";
  }

  if (seen.kind === "unread") {
    return (
      <span>
        {`${seen.why} `}
        {seen.missing ? (
          <button className={LINK} onClick={onPrivate} type="button">
            Use its ssh address
          </button>
        ) : null}
      </span>
    );
  }

  return seen.said.dockerfile ? (
    "Builds with the Dockerfile at its root."
  ) : (
    <span className="text-fg flex items-start gap-2">
      <SeverityMark severity="urgent" />
      <span className="min-w-0">
        {`No Dockerfile at the root of ${seen.said.branch}, so a deploy would fail. `}
        <a
          className={LINK}
          href={DOCKERFILE_DOCS}
          rel="noreferrer"
          target="_blank"
        >
          Write one
        </a>
        , push it, then{" "}
        <button className={LINK} onClick={again} type="button">
          look again
        </button>
        .
      </span>
    </span>
  );
};
