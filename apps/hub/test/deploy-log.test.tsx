import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { DeployLog } from "@/components/deploy";

import { elementsOf } from "./support/markup";
import { project } from "./support/projects";

describe("the log of a deploy", () => {
  test("has its whole height before the first line, so nothing under it moves when the lines come", () => {
    const [log] = elementsOf(
      renderToStaticMarkup(
        <DeployLog following={false} id="3" project={project("shop")} />
      ),
      "[role=log]"
    );

    expect(log?.text).toBe("Reading what the deploy said.");
    expect(log?.attributes.get("class")?.split(" ")).toContain("h-80");
  });
});
