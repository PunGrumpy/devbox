import { describe, expect, test } from "bun:test";

import { MOST_PORTS, portsHere } from "@devbox/daemon/host/ports.ts";
import { MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";

import { makeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";

const SS = [
  'udp   UNCONN 0      0          127.0.0.53%lo:53         0.0.0.0:*    users:(("systemd-resolve",pid=612,fd=13))',
  "udp   UNCONN 0      0                0.0.0.0:41641      0.0.0.0:*",
  'tcp   LISTEN 0      4096             0.0.0.0:22         0.0.0.0:*    users:(("sshd",pid=901,fd=3),("systemd",pid=1,fd=58))',
  "tcp   LISTEN 0      511            127.0.0.1:3773       0.0.0.0:*",
  'tcp   LISTEN 0      4096                [::]:22            [::]:*    users:(("sshd",pid=901,fd=4))',
  "tcp   LISTEN 0      511                    *:443              *:*",
  "",
].join("\n");

describe("devboxd's listening ports", () => {
  test("are each socket ss lists, lowest port first, with the process where ss shows it", async () => {
    const m = makeMachine();
    m.respond = (argv) =>
      argv.join(" ") === "ss -H -ltnup"
        ? { code: 0, stdout: SS, stderr: "" }
        : undefined;

    const { value } = await runWith(m, portsHere);

    expect(value).toEqual([
      { protocol: "tcp", address: "0.0.0.0", port: 22, process: "sshd" },
      { protocol: "tcp", address: "::", port: 22, process: "sshd" },
      {
        protocol: "udp",
        address: "127.0.0.53%lo",
        port: 53,
        process: "systemd-resolve",
      },
      { protocol: "tcp", address: "*", port: 443, process: null },
      { protocol: "tcp", address: "127.0.0.1", port: 3773, process: null },
      { protocol: "udp", address: "0.0.0.0", port: 41_641, process: null },
    ]);
  });

  test("are the lowest MOST_PORTS of thousands, so the host frame stays small", async () => {
    const listening = Array.from({ length: 3700 }, (_, i) => 60_000 - i * 13);
    const m = makeMachine();
    m.respond = (argv) =>
      argv.join(" ") === "ss -H -ltnup"
        ? {
            code: 0,
            stdout: listening
              .map(
                (port) =>
                  `tcp   LISTEN 0      511      127.0.0.1:${port}       0.0.0.0:*    users:(("worker",pid=${port},fd=3))`
              )
              .join("\n"),
            stderr: "",
          }
        : undefined;

    const { value } = await runWith(m, portsHere);

    expect(value.map(({ port }) => port)).toEqual(
      listening.toSorted((a, b) => a - b).slice(0, MOST_PORTS)
    );
    expect(Buffer.byteLength(JSON.stringify(value))).toBeLessThan(
      MAX_HOST_FRAME_BYTES / 8
    );
  });

  test("are none on a machine with no ss", async () => {
    const { value } = await runWith(makeMachine(), portsHere);

    expect(value).toEqual([]);
  });
});
