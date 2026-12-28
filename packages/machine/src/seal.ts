import { Result } from "effect";
import { Base64Url } from "effect/encoding";

/** What a secret is for, which its seal holds it to, so a hub cannot move one to another name. */
export interface SecretFor {
  readonly project: string;
  readonly name: string;
}

/** What the settings of a machine's backups are sealed for. No seal for a secret opens as one of these. */
export const BACKUP_SETTINGS = "backup settings";

/** What a seal is made for, and so all it opens for. */
export type SealedFor = SecretFor | typeof BACKUP_SETTINGS;

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;

const POINT_BYTES = 65;

const IV_BYTES = 12;

const TAG_BYTES = 16;

const bytesOf = (text: string) =>
  Uint8Array.from(new TextEncoder().encode(text));

const purposeOf = (at: SealedFor) =>
  at === BACKUP_SETTINGS
    ? { info: bytesOf("devbox backup settings"), held: bytesOf(at) }
    : {
        info: bytesOf("devbox project secret"),
        held: bytesOf(`${at.project}\n${at.name}`),
      };

const readBytes = (text: string) =>
  Result.map(Base64Url.decode(text), (bytes) => Uint8Array.from(bytes));

const keyBetween = async (
  own: CryptoKey,
  other: CryptoKey,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  use: "decrypt" | "encrypt"
) => {
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: other },
    own,
    256
  );

  const from = await crypto.subtle.importKey("raw", shared, "HKDF", false, [
    "deriveKey",
  ]);

  return await crypto.subtle.deriveKey(
    { salt, info, name: "HKDF", hash: "SHA-256" },
    from,
    { name: "AES-GCM", length: 256 },
    false,
    [use]
  );
};

const pointOf = async (bytes: Uint8Array<ArrayBuffer>) =>
  await crypto.subtle.importKey("raw", bytes, CURVE, true, []);

const joined = (...parts: readonly Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;

  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }

  return all;
};

const written = async (format: "pkcs8" | "raw", key: CryptoKey) =>
  Base64Url.encode(new Uint8Array(await crypto.subtle.exportKey(format, key)));

/**
 * What a machine opens secrets with, each in base64url: the private `key` in PKCS #8, which stays
 * there, and the public `sealTo`, which its projects report.
 */
export interface SealKey {
  readonly key: string;
  readonly sealTo: string;
}

export const newSealKey = async () => {
  const pair = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);

  return {
    key: await written("pkcs8", pair.privateKey),
    sealTo: await written("raw", pair.publicKey),
  } satisfies SealKey;
};

/**
 * `value` sealed to a machine's `sealTo`, for one thing. Only that machine opens it, for that alone:
 * the hub that passes it on, its logs and its storage hold nothing that does. It is a one-time P-256
 * public key, a 12 byte IV and the AES-256-GCM ciphertext, in base64url.
 */
export const seal = async (sealTo: string, at: SealedFor, value: string) => {
  const { held, info } = purposeOf(at);
  const to = Result.getOrThrow(readBytes(sealTo));
  const once = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);

  const point = new Uint8Array(
    await crypto.subtle.exportKey("raw", once.publicKey)
  );

  const key = await keyBetween(
    once.privateKey,
    await pointOf(to),
    joined(point, to),
    info,
    "encrypt"
  );

  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));

  const ciphertext = await crypto.subtle.encrypt(
    { iv, name: "AES-GCM", additionalData: held },
    key,
    bytesOf(value)
  );

  return Base64Url.encode(joined(point, iv, new Uint8Array(ciphertext)));
};

/** The value `seal` sealed for `at`, or a rejection where it was sealed for anything else. */
export const unseal = async (
  { key: kept, sealTo }: SealKey,
  at: SealedFor,
  sealed: string
) => {
  const { held, info } = purposeOf(at);
  const bytes = Result.getOrThrow(readBytes(sealed));

  if (bytes.length < POINT_BYTES + IV_BYTES + TAG_BYTES) {
    throw new Error("too short to be sealed");
  }

  const point = bytes.slice(0, POINT_BYTES);
  const iv = bytes.slice(POINT_BYTES, POINT_BYTES + IV_BYTES);

  const own = await crypto.subtle.importKey(
    "pkcs8",
    Result.getOrThrow(readBytes(kept)),
    CURVE,
    false,
    ["deriveBits"]
  );

  const key = await keyBetween(
    own,
    await pointOf(point),
    joined(point, Result.getOrThrow(readBytes(sealTo))),
    info,
    "decrypt"
  );

  const opened = await crypto.subtle.decrypt(
    { iv, name: "AES-GCM", additionalData: held },
    key,
    bytes.slice(POINT_BYTES + IV_BYTES)
  );

  return new TextDecoder("utf-8", { fatal: true }).decode(opened);
};
