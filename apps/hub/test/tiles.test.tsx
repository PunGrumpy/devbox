import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Tiles } from "@/components/frame";
import { vitalsMeters } from "@/lib/machines";

const GB = 1024 ** 3;

const tiles = (disk: number) =>
  renderToStaticMarkup(
    <Tiles
      tiles={vitalsMeters({
        cpu: null,
        disk: { total: 100 * GB, used: disk * GB },
        load: 0.1,
        memory: { total: 16 * GB, used: GB },
        network: null,
      }).map(({ label, level, percent }) => ({ label, level, value: percent }))}
    />
  );

const diskTile = (disk: number) =>
  /<div[^>]*><dt[^>]*>(?:(?!<\/div>).)*Disk(?:(?!<\/div>).)*<\/div>/u.exec(
    tiles(disk)
  )?.[0] ?? "";

describe("the machine page's vitals tiles", () => {
  test("say a reading's level in words, as the table does", () => {
    expect(diskTile(97)).toContain(", high");
    expect(diskTile(90)).toContain(", warning");
    expect(diskTile(50)).not.toContain("sr-only");
  });

  test("colour a high reading red, as the table and the urgent mark do", () => {
    expect(diskTile(97)).toContain("text-destructive");
    expect(diskTile(97)).toContain("bg-destructive");
    expect(diskTile(90)).not.toContain("destructive");
  });
});
