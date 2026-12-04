import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { RunLogView } from "@/components/run-log";
import { EMPTY_LOG } from "@/lib/install";
import type { Follow } from "@/lib/run-log";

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
});
