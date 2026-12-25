import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { RunLogView } from "@/components/run-log";
import { EMPTY_LOG } from "@/lib/install";
import { FOLLOW_START } from "@/lib/run-log";
import type { Follow } from "@/lib/run-log";

const TAIL = ["zig is installed", "Done"];

const words = (follow: Follow) =>
  renderToStaticMarkup(
    <RunLogView
      follow={follow}
      machine="edge-1"
      onRetry={() => {}}
      tail={TAIL}
    />
  )
    .split(/[<>]/u)
    .filter((text, at) => at % 2 === 0 && text !== "");

describe("RunLogView", () => {
  test("a stopped read with no tail does not say it is waiting", () => {
    const follow: Follow = {
      log: {
        ...EMPTY_LOG,
        misses: 3,
        trouble: "The hub is not answering.",
      },
      phase: "stopped",
    };

    const html = renderToStaticMarkup(
      <RunLogView
        follow={follow}
        machine="edge-1"
        onRetry={() => {}}
        tail={[]}
      />
    );

    expect(html).toContain("Nothing was read.");
    expect(html).not.toContain("Waiting for the first line");
  });

  test("the lines a machine reported have no numbers, since the hub does not know where in the log they stand", () => {
    const said = words(FOLLOW_START);

    expect(said).toContain("zig is installed");
    expect(said).not.toContain("1");
  });

  test("the log itself numbers each line from the first one the run wrote", () => {
    const said = words({
      log: { ...EMPTY_LOG, dropped: 48, lines: TAIL, next: 26 },
      phase: "ended",
    });

    expect(said.slice(-4)).toEqual(["49", "zig is installed", "50", "Done"]);
  });
});
