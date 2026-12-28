const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const IV_BYTES = 12;
const KEY_BITS = 256;

const bytesOf = (text: string) =>
  Uint8Array.from(new TextEncoder().encode(text));

const fromBase64Url = (text: string) =>
  Uint8Array.from(
    atob(text.replaceAll("-", "+").replaceAll("_", "/")),
    (character) => character.codePointAt(0) ?? 0
  );

const toBase64Url = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCodePoint(byte)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

const joined = (...parts: readonly Uint8Array[]) =>
  Uint8Array.from(parts.flatMap((part) => [...part]));

/**
 * Whether this page can seal a secret. A browser gives a page its cryptography over HTTPS and on
 * localhost, and not over plain HTTP.
 */
export const canSeal = () => globalThis.crypto?.subtle !== undefined;

/** What a secret is for, which its seal holds it to. */
export interface SecretFor {
  readonly name: string;
  readonly project: string;
}

/** What the settings of a machine's backups are sealed for, which opens as no project's secret. */
export const BACKUP_SETTINGS = "backup settings";

type SealedFor = SecretFor | typeof BACKUP_SETTINGS;

const purposeOf = (at: SealedFor) =>
  at === BACKUP_SETTINGS
    ? { held: bytesOf(at), info: bytesOf("devbox backup settings") }
    : {
        held: bytesOf(`${at.project}\n${at.name}`),
        info: bytesOf("devbox project secret"),
      };

// WARNING: only a machine opens this, with `unseal` in packages/machine/src/seal.ts; test/seal.test.ts has that open what this seals.
/**
 * `value` sealed to a machine's `sealTo`, for one secret of one project or for its backups, so that
 * the hub that passes it on cannot read it.
 */
export const seal = async (sealTo: string, at: SealedFor, value: string) => {
  const { held, info } = purposeOf(at);
  const { subtle } = crypto;
  const to = fromBase64Url(sealTo);
  const once = await subtle.generateKey(CURVE, true, ["deriveBits"]);
  const point = new Uint8Array(await subtle.exportKey("raw", once.publicKey));

  const shared = await subtle.deriveBits(
    {
      name: "ECDH",
      public: await subtle.importKey("raw", to, CURVE, true, []),
    },
    once.privateKey,
    KEY_BITS
  );

  const key = await subtle.deriveKey(
    { info, hash: "SHA-256", name: "HKDF", salt: joined(point, to) },
    await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]),
    { length: KEY_BITS, name: "AES-GCM" },
    false,
    ["encrypt"]
  );

  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));

  const sealed = await subtle.encrypt(
    { iv, additionalData: held, name: "AES-GCM" },
    key,
    bytesOf(value)
  );

  return toBase64Url(joined(point, iv, new Uint8Array(sealed)));
};
