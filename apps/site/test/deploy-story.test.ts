import { describe, expect, test } from "bun:test";

import { DEPLOY_STEPS } from "@/lib/content";
import { deployAt, REST_MS, RESTING } from "@/lib/deploy-story";

const STORY = Array.from({ length: 320 }, (_, tick) => deployAt(tick * 100));

describe("the story of a deploy", () => {
  test("rests on a live release, long enough to read it", () => {
    expect(RESTING).toEqual({
      done: DEPLOY_STEPS.length,
      release: 14,
      visitors: 14,
    });
    expect(deployAt(REST_MS - 1)).toEqual(RESTING);
  });

  test("moves visitors only once the new release has passed its check and switched", () => {
    for (const { done, release, visitors } of STORY) {
      expect(visitors).toBe(done > 3 ? release : release - 1);
    }
  });

  test("goes on to the next release, and takes no number back", () => {
    for (const [index, now] of STORY.entries()) {
      const before = STORY[index - 1] ?? now;

      expect(now.release).toBeGreaterThanOrEqual(before.release);
      expect(now.visitors).toBeGreaterThanOrEqual(before.visitors);
    }

    expect(STORY.at(-1)?.release).toBeGreaterThan(16);
  });
});
