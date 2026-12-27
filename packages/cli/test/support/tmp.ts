import { afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = mkdtempSync(path.join(tmpdir(), "devbox-test-"));

// oxlint-disable-next-line sonarjs/publicly-writable-directories -- points TMPDIR at a private mkdtemp folder that this run alone writes and removes
process.env.TMPDIR = root;

const CLEANED_WITHIN_MS = 60_000;

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
}, CLEANED_WITHIN_MS);
