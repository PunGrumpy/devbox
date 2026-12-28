import { isIPv4 } from "node:net";

/** One end of a TCP connection. */
export interface End {
  readonly address: string;
  readonly port: number;
}

/** A TCP socket the kernel holds, one that listens or one whose connection is made. */
export interface Socket {
  readonly local: End;
  readonly remote: End;
  readonly isListening: boolean;
  /** What `/proc/<pid>/fd` names it by, as `socket:[<inode>]`. */
  readonly inode: string;
}

const LINE =
  /^\s*\d+: (?<local>[0-9A-F]+):(?<localPort>[0-9A-F]{4}) (?<remote>[0-9A-F]+):(?<remotePort>[0-9A-F]{4}) (?<state>[0-9A-F]{2}) \S+ \S+ \S+\s+\d+\s+\d+ (?<inode>\d+)/u;

const LISTENS = "0A";

const ESTABLISHED = "01";

const CLOSE_WAIT = "08";

const STATES = new Set([LISTENS, ESTABLISHED, CLOSE_WAIT]);

const V4_CHARS = 8;

const V6_CHARS = 32;

const HEX = 16;

const BYTE = 256;

const MAPPED = "0000000000000000FFFF0000";

const bytesOf = (word: string) =>
  [6, 4, 2, 0].map((at) => word.slice(at, at + 2));

const v4Of = (word: string) => {
  const number = Number.parseInt(word, HEX);
  const byteAt = (place: number) => Math.floor(number / place) % BYTE;

  return `${byteAt(1)}.${byteAt(BYTE)}.${byteAt(BYTE ** 2)}.${byteAt(BYTE ** 3)}`;
};

const ZEROS = /(?:^|:)(?<run>0(?::0)+)(?=:|$)/gu;

const runLength = ({ groups }: RegExpExecArray) => groups?.run?.length ?? 0;

const v6Of = (words: string) => {
  const bytes = [0, 8, 16, 24].flatMap((at) =>
    bytesOf(words.slice(at, at + V4_CHARS))
  );

  const groups = [0, 2, 4, 6, 8, 10, 12, 14]
    .map((at) =>
      Number.parseInt(bytes.slice(at, at + 2).join(""), HEX).toString(HEX)
    )
    .join(":");

  const [longest] = [...groups.matchAll(ZEROS)].toSorted(
    (a, b) => runLength(b) - runLength(a)
  );

  if (longest === undefined) {
    return groups;
  }

  const before = groups.slice(0, longest.index);
  const after = groups.slice(longest.index + longest[0].length);

  return `${before}::${after.replace(/^:/u, "")}`;
};

/**
 * The address `/proc/net/tcp` or `tcp6` writes as `hex`, the kernel's words as a machine that keeps
 * the low byte first holds them, or null where it is neither. An IPv4 address a socket for IPv6 holds
 * is the IPv4 one, so one end has one name. A link-local one comes without its zone, which neither
 * file tells.
 */
export const addressOf = (hex: string) => {
  if (hex.length === V4_CHARS) {
    return v4Of(hex);
  }

  if (hex.length !== V6_CHARS) {
    return null;
  }

  return hex.startsWith(MAPPED) ? v4Of(hex.slice(-V4_CHARS)) : v6Of(hex);
};

/**
 * The socket a line of `/proc/net/tcp` or `tcp6` is, or null for its heading, for one that is still
 * being made or already closed, and for one no process can hold.
 */
export const socketOf = (line: string) => {
  const found = LINE.exec(line)?.groups;

  if (found === undefined || !STATES.has(found.state ?? "")) {
    return null;
  }

  const {
    inode = "0",
    local = "",
    localPort = "",
    remote = "",
    remotePort = "",
    state,
  } = found;

  const here = addressOf(local);
  const there = addressOf(remote);

  return here === null || there === null || inode === "0"
    ? null
    : ({
        inode,
        local: { address: here, port: Number.parseInt(localPort, HEX) },
        remote: { address: there, port: Number.parseInt(remotePort, HEX) },
        isListening: state === LISTENS,
      } satisfies Socket);
};

/** Whether `address` leads back to the machine, or the container, that uses it. */
export const isLoopback = (address: string) =>
  address === "::1" || address.startsWith("127.");

const V4_NOT_PUBLIC = [
  { first: 10, second: [0, 255] },
  { first: 100, second: [64, 127] },
  { first: 127, second: [0, 255] },
  { first: 169, second: [254, 254] },
  { first: 172, second: [16, 31] },
  { first: 192, second: [168, 168] },
] as const;

const V6_NOT_PUBLIC = [
  [0xfc_00, 0xfd_ff],
  [0xfe_80, 0xfe_bf],
] as const;

const isWithin = (number: number, [from, to]: readonly [number, number]) =>
  from <= number && number <= to;

/**
 * Whether `address`, as `addressOf` writes it, may be anybody's on the internet: neither loopback,
 * private, a carrier's or a tailnet's, link-local nor unique local. One it does not know is public.
 */
export const isPublic = (address: string) => {
  if (isIPv4(address)) {
    const [one = 0, two = 0] = address.split(".").map(Number);

    return !V4_NOT_PUBLIC.some(
      ({ first, second }) => first === one && isWithin(two, second)
    );
  }

  const group = Number.parseInt(address, HEX);

  return (
    !isLoopback(address) &&
    !V6_NOT_PUBLIC.some((range) => isWithin(group, range))
  );
};
