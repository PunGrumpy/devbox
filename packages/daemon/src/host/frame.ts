import type { Inventory } from "@devbox/machine/inventory.ts";
import { HostFrame, MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Schema } from "effect";

const GOES_FIRST = ["processes", "ports", "services", "disks"] as const;

const frameOf = (host: Inventory) =>
  Schema.encodeSync(HostFrame)({ kind: "host", host });

const without = (
  host: Inventory,
  parts: readonly (typeof GOES_FIRST)[number][]
) =>
  parts.length === 0
    ? host
    : {
        ...host,
        ...Object.fromEntries(parts.map((part) => [part, []])),
        unread: [...new Set([...(host.unread ?? []), ...parts])],
      };

/**
 * The frame that carries `host` to the hub. The hub passes over one longer than
 * `MAX_HOST_FRAME_BYTES` whole, so where names here are that long it leaves out whole lists, the
 * processes first, and names each in `unread`.
 */
export const hostFrameOf = (host: Inventory) => {
  for (const [dropped] of GOES_FIRST.entries()) {
    const frame = frameOf(without(host, GOES_FIRST.slice(0, dropped)));

    if (Buffer.byteLength(frame) <= MAX_HOST_FRAME_BYTES) {
      return frame;
    }
  }

  return frameOf(without(host, GOES_FIRST));
};
