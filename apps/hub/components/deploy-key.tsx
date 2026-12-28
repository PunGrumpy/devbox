import type { ReactNode } from "react";

import { Command } from "@/components/command";
import { CopyLabel, useCopied } from "@/components/copy";
import { Step } from "@/components/form";
import { Panel, PILL, SMALL_ACTION } from "@/components/frame";
import { LinkOutIcon } from "@/components/icons";
import { RunMark } from "@/components/mark";
import { ago } from "@/lib/machines";
import { whyText } from "@/lib/projects";
import type { Project, Release } from "@/lib/projects";
import { hostAndPath, keysPage } from "@/lib/repo";

const NOTE = "text-muted text-sm leading-normal wrap-anywhere";

const AddIt = ({ url }: { url: string }) => {
  const page = keysPage(url);
  const place = hostAndPath(url);

  return (
    <>
      <p className={NOTE}>
        {`Paste it in the settings of ${place}, as a deploy key. Read access is all it needs, so leave write access off.`}
      </p>
      {page === null ? null : (
        <a
          className={`${PILL} self-start`}
          href={page.href}
          rel="noreferrer"
          target="_blank"
        >
          {`Add it on ${page.name}`}
          <LinkOutIcon />
        </a>
      )}
    </>
  );
};

interface DeployKeyPanelProps {
  deployKey: string;
  /** Deploy, which tries the repo again. */
  foot: ReactNode;
  now: number;
  project: Project;
  /** The release that found the repo without the key. */
  release: Release;
}

/**
 * What a private repo needs before its first deploy: the key its machine made, where it goes, and
 * what happens then. Every private repo passes through here once, so it reads as the next step
 * and not as a failure. The machine's own words stay at its end, for a repo it cannot read for
 * another reason.
 */
export const DeployKeyPanel = ({
  deployKey,
  foot,
  now,
  project,
  release,
}: DeployKeyPanelProps) => {
  const { branch, follow, url = "" } = project.spec.source;
  const { machine } = project;

  return (
    <Panel
      foot={foot}
      meta="Its repo cannot be read yet"
      title="Add its deploy key"
    >
      <ol className="flex max-w-(--measure) flex-col gap-6">
        <Step number={1} title="Copy the key">
          <p className={NOTE}>
            {`${machine} made it for this project alone, and keeps its private half.`}
          </p>
          <Command label="Copy the deploy key" text={deployKey} />
        </Step>
        <Step number={2} title="Add it to the repo">
          <AddIt url={url} />
        </Step>
        <Step number={3} title="Deploy">
          {follow === true ? (
            <p className={`${NOTE} flex items-start gap-2`}>
              <RunMark status="running" />
              <span className="min-w-0">
                {`${machine} looks again every few minutes, and deploys ${branch ?? "it"} by itself once it can. Deploy again to have it look at once.`}
              </span>
            </p>
          ) : (
            <p className={NOTE}>Deploy again once the repo has the key.</p>
          )}
        </Step>
      </ol>
      {release.why === null ? null : (
        <p className="text-muted mt-6 max-w-(--measure) text-xs leading-normal wrap-anywhere">
          {`Last try, ${ago(release.endedAt ?? release.askedAt, now)}: ${whyText(release.why)}`}
        </p>
      )}
    </Panel>
  );
};

/** Copies the key a private repo is read with, for when it goes to another repo or was taken off one. */
export const CopyDeployKey = ({ deployKey }: { deployKey: string }) => {
  const { copied, copy } = useCopied(deployKey);

  return (
    <button
      aria-label={copied ? "Copied" : "Copy the deploy key"}
      className={SMALL_ACTION}
      onClick={() => {
        void copy();
      }}
      type="button"
    >
      <CopyLabel copied={copied}>Copy</CopyLabel>
    </button>
  );
};
