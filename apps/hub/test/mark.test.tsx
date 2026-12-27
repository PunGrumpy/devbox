import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MachineAttention } from "@/components/attention";
import { SeverityMark } from "@/components/mark";
import type { Item } from "@/lib/attention";

import { databaseMachine } from "./support/databases";

const RING = "mask-[radial-gradient(circle,transparent";
const NOW = Date.parse("2026-12-02T12:00:00Z");

const reboot = (severity: Item["severity"]) =>
  ({ at: null, kind: "reboot", machine: "edge-7", severity }) satisfies Item;

const rowOf = (severity: Item["severity"]) =>
  renderToStaticMarkup(
    <MachineAttention
      items={[reboot(severity)]}
      machine={databaseMachine("edge-7", [])}
      now={NOW}
    />
  );

describe("a warning", () => {
  test("is a ring and a failure a dot, so the two are told apart without colour", () => {
    expect(renderToStaticMarkup(<SeverityMark severity="warning" />)).toContain(
      RING
    );
    expect(
      renderToStaticMarkup(<SeverityMark severity="urgent" />)
    ).not.toContain(RING);
  });

  test("wears the same two on a machine's page", () => {
    expect(rowOf("warning")).toContain(RING);
    expect(rowOf("urgent")).not.toContain(RING);
    expect(rowOf("urgent")).toContain("bg-destructive");
  });
});
