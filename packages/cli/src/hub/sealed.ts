import { Option } from "effect";

/**
 * Seals a document with AES-256-GCM under a key derived from the `HUB_STORE_KEY` secret, so what
 * the hub on Cloudflare keeps holds no secret in plain text. The document's name is bound to its
 * text, so a sealed document opens under its own name alone.
 */
export interface Sealer {
  readonly seal: (name: string, text: string) => Promise<string>;
  /** The text, or none when the sealed text is not one this key sealed under this name. */
  readonly open: (
    name: string,
    sealed: string
  ) => Promise<Option.Option<string>>;
}

/** The fewest characters `HUB_STORE_KEY` takes. */
export const MIN_STORE_KEY = 32;

const VERSION = "v1";
const IV_BYTES = 12;
const encoder = new TextEncoder();

const derive = async (secret: string) => {
  const base = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    "HKDF",
    false,
    ["deriveKey"]
  );

  return await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("devbox hub"),
      info: encoder.encode("devbox hub store v1"),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
};

const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  Buffer.from(
    bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  ).toString("base64url");

const bytesOf = (text: string) =>
  new Uint8Array(Buffer.from(text, "base64url"));

/** The sealer for `HUB_STORE_KEY`, or none when it is unset or shorter than devbox takes. */
export const sealerOf = (secret: string | undefined) => {
  if (secret === undefined || secret.trim().length < MIN_STORE_KEY) {
    return Option.none<Sealer>();
  }

  let key: Promise<CryptoKey> | undefined;

  const keyOf = async () => {
    key ??= derive(secret);

    return await key;
  };

  const sealer: Sealer = {
    seal: async (name, text) => {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));

      const sealed = await crypto.subtle.encrypt(
        { iv, name: "AES-GCM", additionalData: encoder.encode(name) },
        await keyOf(),
        encoder.encode(text)
      );

      return `${VERSION}.${base64url(iv)}.${base64url(sealed)}`;
    },
    open: async (name, sealed) => {
      const [version, iv, data, ...rest] = sealed.split(".");

      if (
        version !== VERSION ||
        iv === undefined ||
        data === undefined ||
        rest.length > 0
      ) {
        return Option.none();
      }

      try {
        const opened = await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: bytesOf(iv),
            additionalData: encoder.encode(name),
          },
          await keyOf(),
          bytesOf(data)
        );

        return Option.some(new TextDecoder().decode(opened));
      } catch {
        return Option.none();
      }
    },
  };

  return Option.some(sealer);
};

export const NO_STORE_KEY = `Set the HUB_STORE_KEY secret on the Worker to ${MIN_STORE_KEY} or more random characters, such as the output of openssl rand -base64 32. The hub seals the logins and addresses you connect with it.`;
