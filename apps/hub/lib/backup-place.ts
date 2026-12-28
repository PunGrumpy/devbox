/** The kinds of place the page sets backups up in, as the person picks one. */
export const PLACES = [
  { key: "r2", label: "Cloudflare R2" },
  { key: "s3", label: "S3 or like it" },
] as const;

type PlaceKind = (typeof PLACES)[number]["key"];

/** What a person typed of where backups go. Both kinds share the bucket and its keys. */
export interface PlaceDraft {
  /** An R2 account's ID, or the endpoint Cloudflare shows with it. */
  readonly account: string;
  readonly bucket: string;
  readonly endpoint: string;
  readonly keyId: string;
  readonly kind: PlaceKind;
  readonly region: string;
  readonly secret: string;
}

export const EMPTY_PLACE: PlaceDraft = {
  account: "",
  bucket: "",
  endpoint: "",
  keyId: "",
  kind: "r2",
  region: "",
  secret: "",
};

type PlaceField = Exclude<keyof PlaceDraft, "kind">;

/** The fields each kind of place asks for, in the order the page shows them. */
export const PLACE_FIELDS = {
  r2: ["account", "bucket", "keyId", "secret"],
  s3: ["endpoint", "region", "bucket", "keyId", "secret"],
} as const satisfies Record<PlaceKind, readonly PlaceField[]>;

/** What a machine opens: where its backups go, and what opens them. */
export interface BackupPlace {
  readonly bucket: string;
  readonly endpoint: string;
  readonly folder: string;
  readonly keyId: string;
  readonly password: string;
  readonly region: string;
  readonly secret: string;
}

// WARNING: a machine decides, by `Place` in packages/machine/src/backup-settings.ts, and backup-place.test.ts holds these to it.
const TAKEN = {
  bucket: /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u,
  endpoint:
    /^https:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]{0,250}[A-Za-z0-9])?(?::\d{1,5})?$/u,
  keyId: /^[!-&(-~]{1,256}$/u,
  password: /^(?!\s)[^\p{Cc}\p{Zl}\p{Zp}]{1,128}(?<!\s)$/u,
  region: /^[a-z0-9][a-z0-9-]{0,62}$/u,
  secret: /^[!-&(-~]{1,256}$/u,
} satisfies Record<Exclude<keyof BackupPlace, "folder">, RegExp>;

const R2_ACCOUNT =
  /^(?:https:\/\/)?(?<id>[0-9a-f]{32})(?<zone>\.(?:eu|fedramp|us))?(?:\.r2\.cloudflarestorage\.com(?:\/.*)?)?$/iu;

const r2Endpoint = (typed: string) => {
  const { id = "", zone = "" } = R2_ACCOUNT.exec(typed.trim())?.groups ?? {};

  return id === ""
    ? ""
    : `https://${id}${zone}.r2.cloudflarestorage.com`.toLowerCase();
};

const s3Endpoint = (typed: string) => {
  const address = typed.trim().replace(/\/$/u, "");

  return address === "" || address.includes("://")
    ? address
    : `https://${address}`;
};

const R2_REGION = "auto";

const whereIn = ({ account, endpoint, kind, region }: PlaceDraft) =>
  kind === "r2"
    ? { endpoint: r2Endpoint(account), region: R2_REGION }
    : { endpoint: s3Endpoint(endpoint), region: region.trim() };

/** The endpoint an S3 one goes in as, where that is not what was typed. */
export const endpointSent = ({ endpoint }: Pick<PlaceDraft, "endpoint">) => {
  const sent = s3Endpoint(endpoint);

  return sent === endpoint.trim() || !TAKEN.endpoint.test(sent)
    ? undefined
    : sent;
};

const PROBLEM = {
  account:
    "An account ID is 32 letters and digits. The endpoint Cloudflare shows works too.",
  bucket:
    "A bucket’s name is 3 to 63 lowercase letters, digits, hyphens and dots.",
  endpoint: "An endpoint begins with https:// and has nothing after the host.",
  keyId: "Paste the access key ID as it was shown, with no space or quote.",
  region: "A region is lowercase, such as eu-central-1.",
  secret:
    "Paste the secret access key as it was shown, with no space or quote.",
} satisfies Record<PlaceField, string>;

/** What is wrong with each field of the kind picked, for the fields where something is. */
export const placeProblems = (draft: PlaceDraft) => {
  const { endpoint, region } = whereIn(draft);

  const isTaken = {
    account: endpoint !== "",
    bucket: TAKEN.bucket.test(draft.bucket.trim()),
    endpoint: TAKEN.endpoint.test(endpoint),
    keyId: TAKEN.keyId.test(draft.keyId.trim()),
    region: TAKEN.region.test(region),
    secret: TAKEN.secret.test(draft.secret.trim()),
  } satisfies Record<PlaceField, boolean>;

  return new Map(
    PLACE_FIELDS[draft.kind].flatMap((field) =>
      isTaken[field] ? [] : [[field, PROBLEM[field]] as const]
    )
  );
};

/** What is wrong with a password that opens backups already made, or null when nothing is. */
export const passwordProblem = (typed: string) =>
  TAKEN.password.test(typed)
    ? null
    : "A password is one line of 1 to 128 characters, with no space at either end.";

const MOST_FOLDER = 63;

/**
 * The folder of the bucket a machine's backups go in: its name, with a hyphen for each character a
 * folder cannot have.
 */
export const folderFor = (name: string) => {
  const kept = name.replaceAll(/[^A-Za-z0-9._-]+/gu, "-").slice(0, MOST_FOLDER);

  return /^[A-Za-z0-9]/u.test(kept)
    ? kept
    : `machine${kept}`.slice(0, MOST_FOLDER);
};

/** What is sealed to the machine `name` of a draft {@link placeProblems} finds nothing wrong with. */
export const placeFor = (draft: PlaceDraft, password: string, name: string) =>
  ({
    ...whereIn(draft),
    bucket: draft.bucket.trim(),
    folder: folderFor(name),
    keyId: draft.keyId.trim(),
    secret: draft.secret.trim(),
    password,
  }) satisfies BackupPlace;

const LETTERS = "0123456789abcdefghjkmnpqrstvwxyz";

const GROUPS = 7;

const GROUP = 4;

/**
 * A password with 140 bits of the browser's own randomness, in letters and digits that are not taken
 * for one another, in groups a person can read out.
 */
export const makePassword = () => {
  const letters = Array.from(
    crypto.getRandomValues(new Uint8Array(GROUPS * GROUP)),
    (byte) => LETTERS[byte % LETTERS.length] ?? ""
  );

  return Array.from({ length: GROUPS }, (_, at) =>
    letters.slice(at * GROUP, (at + 1) * GROUP).join("")
  ).join("-");
};
