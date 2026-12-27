import type { Inventory } from "@devbox/machine/inventory.ts";
import { HostFrame, MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Schema } from "effect";

const GOES_FIRST = ["processes", "ports", "services", "disks"] as const;

const frameOf = (host: Inventory) =>
  Schema.encodeSync(HostFrame)({ kind: "host", host });

/**
 * The frame that carries `host` to the hub. The hub passes over one longer than
 * `MAX_HOST_FRAME_BYTES` whole, so where names here are that long it leaves out whole lists, the
 * processes first, and names each in `unread`.
 */
export const hostFrameOf = (host: Inventory) => {
  let sent = host;
  let frame = frameOf(sent);

  for (const part of GOES_FIRST) {
    if (Buffer.byteLength(frame) <= MAX_HOST_FRAME_BYTES) {
      break;
    }

    sent = {
      ...sent,
      [part]: [],
      unread: [...new Set([...(sent.unread ?? []), part])],
    };
    frame = frameOf(sent);
  }

  return frame;
};
