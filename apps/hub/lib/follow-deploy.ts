import type { FetchLike } from "@/lib/auth";
import { requestProjectLog } from "@/lib/project-ops";
import type { ProjectName, Report } from "@/lib/projects";

const FOLLOW_MS = 2000;
const TROUBLE_MS = 5000;

/** What a deploy has said so far, and why the last read of it failed. */
export interface DeployRead {
  readonly cut: boolean;
  readonly id: string;
  readonly lines: readonly string[];
  readonly trouble: string | null;
}

interface FollowOptions {
  /** Whether the deploy is on its way, so that there is more to read after this. */
  readonly following: boolean;
  readonly onRead: (read: DeployRead, report: Report | null) => void;
  readonly onSignedOut: () => void;
  readonly request?: FetchLike;
  readonly restMs?: number;
}

/**
 * Reads what the deploy of `id` says, once or for as long as it is on its way, and stops when the
 * function it returns is called. A read that fails keeps the lines before it. A page nobody looks
 * at asks for nothing.
 */
export const followDeploy = (
  named: ProjectName,
  id: string,
  { following, onRead, onSignedOut, request, restMs = FOLLOW_MS }: FollowOptions
) => {
  let live = true;
  let last: DeployRead = { id, cut: false, lines: [], trouble: null };
  let timer: ReturnType<typeof setTimeout> | undefined;

  const ask = async () => {
    const outcome = await requestProjectLog(
      named,
      { log: "deploy", release: id },
      request
    );

    if (!live) {
      return;
    }

    if (!outcome.ok && outcome.signedOut) {
      onSignedOut();

      return;
    }

    last = outcome.ok
      ? {
          id,
          cut: outcome.value.cut,
          lines: outcome.value.lines,
          trouble: null,
        }
      : { ...last, trouble: outcome.message };

    onRead(last, outcome.ok ? outcome.value.project : null);

    if (following) {
      rest(outcome.ok ? restMs : Math.max(restMs, TROUBLE_MS));
    }
  };

  const rest = (ms: number) => {
    timer = setTimeout(() => {
      if (document.hidden) {
        rest(ms);
      } else {
        void ask();
      }
    }, ms);
  };

  void ask();

  return () => {
    live = false;
    clearTimeout(timer);
  };
};
