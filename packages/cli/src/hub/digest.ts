import { createHash } from "node:crypto";

/**
 * The SHA-256 of `text` in hex, as the tables of invites and agents' tokens hold it. It stays apart
 * from `urlDigest` because a token already given is found only under the encoding it was kept in. The
 * digests in `mcp.ts` are bytes, which `timingSafeEqual` compares.
 */
export const hexDigest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

/**
 * The SHA-256 of `text` in base64url, as join codes and join tokens are kept, and as the S256
 * challenge of a PKCE verifier is written (RFC 7636).
 */
export const urlDigest = (text: string) =>
  createHash("sha256").update(text).digest("base64url");
