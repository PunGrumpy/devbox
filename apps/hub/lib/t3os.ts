import { ago, osOf } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { compareVersions } from "@/lib/version";

const LABELS = new Map([
  ["boot.clock", "Clock"],
  ["boot.kernel", "Kernel"],
  ["boot.lid", "Running with the lid shut"],
  ["boot.power-loss", "Start after a power cut"],
  ["boot.sleep", "Staying awake"],
  ["boot.tailscale", "Tailscale"],
  ["boot.time-sync", "Clock sync"],
  ["boot.unlock", "Start without a passphrase"],
  ["boot.watchdog", "Restart after a crash"],
  ["jobs.oom", "Running out of memory"],
  ["jobs.orphans", "Dev servers left running"],
  ["jobs.runner", "Job runner"],
  ["jobs.t3-connect-log", "T3 Connect"],
  ["jobs.t3-local", "T3 Code"],
  ["jobs.user-services", "Services after sign-out"],
  ["limits.cpu", "Processor speed"],
  ["limits.disk", "Disk space"],
  ["limits.git-tmp-packs", "Leftovers of cut-off Git fetches"],
  ["limits.open-files", "Open files"],
  ["limits.ram", "Usable memory"],
  ["limits.reflink", "Copies that share disk space"],
  ["limits.swap", "Swap"],
  ["limits.tmp", "Room for temporary files"],
  ["limits.vdo", "Space in the compressed pool"],
  ["limits.watchers", "Watched files"],
  ["manifest.file", "Guide for agents"],
  ["manifest.linked", "Guide for agents, as they load it"],
  ["manifest.version", "Version of t3os"],
  ["sandbox.firewall", "Firewall"],
  ["sandbox.harness", "Agents working without questions"],
  ["sandbox.install", "Agents installing packages"],
  ["sandbox.kvm", "Virtual machines"],
  ["sandbox.snapshots", "Snapshots"],
  ["sandbox.userns", "Browser sandbox"],
  ["screen.agent-browser", "Browser for agents"],
  ["screen.agent-shell", "Agents' shells"],
  ["screen.browser", "Browser"],
  ["screen.control", "Mouse and keyboard for agents"],
  ["screen.desktop-mcp", "Desktop tools for agents"],
  ["screen.display", "Shared screen"],
  ["screen.spaces", "A screen for each agent"],
  ["screen.vnc", "Watching the screen"],
  ["shell.claude", "Shell Claude Code uses"],
  ["shell.login", "Login shell"],
  ["shell.node", "Node.js"],
  ["shell.plain-path", "Commands over SSH"],
  ["tools.agent", "Tools agents use"],
  ["tools.agent-updates", "Updates of the agents"],
  ["tools.build", "Build tools"],
  ["tools.core", "Basic tools"],
  ["tools.media", "Image and video tools"],
  ["tools.python", "Python"],
]);

const STATES = new Map([
  ["FAIL", "Failed"],
  ["WARN", "Warning"],
]);

const MOST_SHOWN = 6;

const RELEASES = "https://github.com/pingdotgg/t3os/releases/tag/v";

/** What to tell an agent on the machine, since t3os is updated by an agent that follows its guide. */
export const T3OS_UPDATE = "Run t3os update and follow it.";

const saidOf = ({ doctor, state }: Machine, failed: number, now: number) => {
  if (doctor === undefined) {
    return state === "offline"
      ? "What t3os doctor finds shows here while the machine is online."
      : "The hub has no result of t3os doctor yet. The newest devbox sends one once an hour.";
  }

  const at = ago(doctor.checkedAt, now);

  if (failed > 0) {
    return `${failed} ${failed === 1 ? "check" : "checks"} of t3os doctor did not pass ${at}.`;
  }

  return `t3os doctor found nothing ${doctor.failed.length === 0 ? "" : "else "}wrong ${at}.`;
};

const standingOf = (version: string, latest: string | null) => {
  const order = latest === null ? null : compareVersions(latest, version);

  if (order === null) {
    return { behind: false, standing: version };
  }

  return order > 0
    ? { behind: true, standing: `${version}, newest ${latest}` }
    : { behind: false, standing: `${version}, the newest` };
};

/**
 * What a machine's Overview says of its t3os, or null on a machine without it: its version beside
 * the newest one the hub knows, and the checks of `t3os doctor` that did not pass. The check of
 * the version is left out where the hub says itself that a newer one is out, and a detail that an
 * earlier check has said already is not said again.
 */
export const t3osOf = (
  machine: Machine,
  latest: string | null,
  now: number
) => {
  const version = osOf(machine)?.t3os;

  if (version === undefined) {
    return null;
  }

  const { behind, standing } = standingOf(version, latest);

  const failed = (machine.doctor?.failed ?? []).filter(
    ({ check }) => !behind || check !== "manifest.version"
  );

  return {
    checks: failed
      .slice(0, MOST_SHOWN)
      .map(({ check, detail, status }, at) => ({
        check,
        detail: failed.slice(0, at).some((before) => before.detail === detail)
          ? ""
          : detail,
        label: LABELS.get(check) ?? check,
        state: STATES.get(status) ?? status,
      })),
    more: Math.max(0, failed.length - MOST_SHOWN),
    newer: behind ? latest : null,
    said: saidOf(machine, failed.length, now),
    standing,
  };
};

/** The page of a release of t3os, which says what is new in it. */
export const releaseOf = (version: string) => `${RELEASES}${version}`;
