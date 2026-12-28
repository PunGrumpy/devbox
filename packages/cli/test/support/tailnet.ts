import type { FakeMachine } from "./host.ts";

const deviceOf = (name: string, at: number) => ({
  HostName: name,
  DNSName: `${name}.tail1234.ts.net.`,
  TailscaleIPs: [`100.64.${Math.floor(at / 250)}.${1 + (at % 250)}`],
  OS: "linux",
  Online: true,
});

const statusOf = (peers: number) =>
  JSON.stringify({
    Self: deviceOf("edge-7", 0),
    Peer: Object.fromEntries(
      Array.from({ length: peers }, (_, at) => [
        `nodekey:${at}`,
        deviceOf(`box-${at}`, at + 1),
      ])
    ),
  });

/** Puts `m` on a tailnet with that many other devices. */
export const joinTailnet = (m: FakeMachine, peers: number) => {
  m.binaries.add("tailscale");
  m.respond = (argv) =>
    argv.join(" ") === "tailscale status --json"
      ? { code: 0, stdout: statusOf(peers), stderr: "" }
      : undefined;
};
