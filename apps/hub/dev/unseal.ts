import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";

import { z } from "zod";

const POINT_BYTES = 65;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/** A key a made-up machine opens settings with, and the public half it reports. */
export const newSealKey = () => {
  const key = createECDH("prime256v1");

  return { key, sealTo: key.generateKeys("base64url") };
};

export type SealKey = ReturnType<typeof newSealKey>;

const placeSchema = z.strictObject({
  bucket: z.string(),
  endpoint: z.string(),
  folder: z.string(),
  keyId: z.string(),
  password: z.string(),
  region: z.string(),
  secret: z.string(),
});

/** Where backups go, as the page seals it for one machine. */
export type Place = z.infer<typeof placeSchema>;

const openWith = ({ key, sealTo }: SealKey, sealed: string) => {
  const bytes = Buffer.from(sealed, "base64url");
  const point = bytes.subarray(0, POINT_BYTES);
  const body = bytes.subarray(POINT_BYTES + IV_BYTES, -TAG_BYTES);

  const opens = hkdfSync(
    "sha256",
    key.computeSecret(point),
    Buffer.concat([point, Buffer.from(sealTo, "base64url")]),
    "devbox backup settings",
    KEY_BYTES
  );

  const cipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(opens),
    bytes.subarray(POINT_BYTES, POINT_BYTES + IV_BYTES)
  );

  cipher.setAAD(Buffer.from("backup settings"));
  cipher.setAuthTag(bytes.subarray(-TAG_BYTES));

  return placeSchema.parse(
    JSON.parse(Buffer.concat([cipher.update(body), cipher.final()]).toString())
  );
};

/** The settings `sealed` holds for the made-up machine whose key this is, or null where it opens none. */
export const openPlace = (key: SealKey, sealed: string) => {
  try {
    return openWith(key, sealed);
  } catch {
    return null;
  }
};
