import { createHash } from "node:crypto";

import type { SshKey, Users } from "@devbox/machine/vitals.ts";

import { HIDDEN, sendable } from "./redact.ts";

/** The most keys a report carries. */
export const MOST_KEYS = 20;

const COMMENT_CHARS = 64;
const LENGTH_BYTES = 4;

const TYPE = /^[a-z\d-]{3,48}(?:@openssh\.com)?$/u;
const BASE64 = /^[A-Za-z\d+/]+={0,2}$/u;
const WIDE = /[A-Za-z\d+/]{40,}={0,2}/gu;
const TOKEN = /\\"|"|[ \t]+|[^\\" \t]+|\\/gu;

const startsWithType = (key: Buffer, type: string) => {
  const end = LENGTH_BYTES + type.length;

  return (
    key.length > end &&
    key.readUInt32BE(0) === type.length &&
    key.toString("latin1", LENGTH_BYTES, end) === type
  );
};

const keyIn = (text: string) => {
  const [type = "", blob = "", ...words] = text.split(/[ \t]+/u);

  if (!TYPE.test(type) || !BASE64.test(blob)) {
    return [];
  }

  const key = Buffer.from(blob, "base64");
  const digest = createHash("sha256").update(key).digest("base64");

  return startsWithType(key, type)
    ? [
        {
          type,
          fingerprint: `SHA256:${digest.replace("=", "")}`,
          said: words.join(" "),
        },
      ]
    : [];
};

const afterOptions = (line: string) => {
  let quoted = false;

  for (const { 0: token, index } of line.matchAll(TOKEN)) {
    if (token === '"') {
      quoted = !quoted;
    } else if (!quoted && token.trim() === "") {
      return line.slice(index).trim();
    }
  }

  return "";
};

const keyOn = (line: string) => {
  const key = keyIn(line);

  return key.length > 0 ? key : keyIn(afterOptions(line));
};

const commentOf = (said: string) => {
  const comment = sendable(said.replaceAll(WIDE, HIDDEN), COMMENT_CHARS);

  return comment === "" || comment === HIDDEN ? null : comment;
};

/**
 * The keys an `authorized_keys` file holds, each once. A line that is no key is passed over, and so
 * are the options before one, which may name a command or a secret. What a comment holds that is as
 * wide as a key is hidden, since it may be one, pasted on the same line.
 */
export const keysIn = (text: string) => {
  const keys = new Map(
    text
      .split("\n")
      .flatMap((line) => keyOn(line.trim()))
      .map((key) => [key.fingerprint, key])
  );

  const listed: readonly SshKey[] = [...keys.values()]
    .slice(0, MOST_KEYS)
    .map(({ fingerprint, said, type }) => ({
      type,
      fingerprint,
      comment: commentOf(said),
    }));

  return { listed, more: keys.size - listed.length } satisfies NonNullable<
    Users["own"]["keys"]
  >;
};
