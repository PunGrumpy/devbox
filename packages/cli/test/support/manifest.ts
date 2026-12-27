import { readFileSync } from "node:fs";
import path from "node:path";

const MANIFEST = path.join(import.meta.dir, "..", "..", "package.json");

/**
 * The CLI's own package.json with another oldest Bun in the place where it names it, so a test that
 * expects a refusal fails once that place moves.
 */
export const manifestWanting = (bun: string) =>
  readFileSync(MANIFEST, "utf-8").replace(
    /(?<="engines": \{\s*"bun": ">=)[^"]+/u,
    bun
  );
