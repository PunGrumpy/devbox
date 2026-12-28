import { connectionsReader } from "@devbox/daemon/connections/look.ts";
import { remembering, toldOf } from "@devbox/daemon/connections/memory.ts";
import { packed } from "@devbox/machine/connections.ts";

import { containing, holding, inService } from "../support/connections.ts";
import type { FakeHolder, FakeSocketRow } from "../support/connections.ts";
import { makeMachine } from "../support/host.ts";
import { runWith } from "../support/run.ts";
import type { Random, Search } from "./search.ts";

const PLACES = [
  "nginx",
  "sshd",
  "relay",
  "proxy",
  "web",
  "main",
  "stranger",
] as const;

type Place = (typeof PLACES)[number];

const PORTS = [22, 80, 443, 3000, 5432, 8080, 50_051] as const;

const WRITTEN = ["IPv4", "IPv6", "IPv4 as IPv6"] as const;

type Written = (typeof WRITTEN)[number];

type Step =
  | {
      readonly do: "in";
      readonly place: Place;
      readonly port: (typeof PORTS)[number];
      readonly from: "public" | "private";
      readonly as: Written;
    }
  | { readonly do: "out"; readonly place: Place; readonly as: Written }
  | { readonly do: "quiet"; readonly place: Place }
  | { readonly do: "docker"; readonly is: "gone" | "silent" };

const ON_MACHINE: ReadonlySet<Place> = new Set(["nginx", "sshd", "relay"]);

const NAMES = [
  ["proxy", "devbox-proxy"],
  ["web", "devbox-web-3"],
  ["main", "devbox--db-main"],
  ["stranger", "stranger"],
] as const;

const FIRST_LENT_PORT = 32_768;

const UNITS = {
  nginx: "nginx.service",
  sshd: "ssh.service",
  relay: "docker.service",
} as const;

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  in: (random) => ({
    do: "in",
    place: random.pick(PLACES),
    port: random.pick(PORTS),
    from: random.pick(["public", "private"]),
    as: random.pick(WRITTEN),
  }),
  out: (random) => ({
    do: "out",
    place: random.pick(PLACES),
    as: random.pick(WRITTEN),
  }),
  quiet: (random) => ({ do: "quiet", place: random.pick(PLACES) }),
  docker: (random) => ({ do: "docker", is: random.pick(["gone", "silent"]) }),
};

const DOES = [
  "in",
  "in",
  "in",
  "in",
  "in",
  "in",
  "out",
  "out",
  "quiet",
  "docker",
] as const satisfies readonly Step["do"][];

interface Came {
  readonly address: string;
  readonly mustHide: boolean;
  readonly mustTell: boolean;
}

const addressAt = (at: number, isSix: boolean, isPublic: boolean) => {
  if (isSix) {
    return `${isPublic ? "2001:db8" : "fd00"}::a:${(at + 16).toString(16)}`;
  }

  return `${isPublic ? "203.0.113" : "100.64.0"}.${at + 100}`;
};

const localAt = (place: Place, isSix: boolean) => {
  const at = PLACES.indexOf(place) + 1;

  return isSix ? `fd00::b:${at}` : `100.64.0.${at}`;
};

const rowOf = (step: Step & { do: "in" | "out" }, at: number) => {
  const isSix = step.as === "IPv6";
  const local = localAt(step.place, isSix);
  const isPublic = step.do === "out" || step.from === "public";
  const address = addressAt(at, isSix, isPublic);
  const isIn = step.do === "in";

  const row = {
    local: `${local} ${isIn ? step.port : 41_000 + at}`,
    remote: `${address} ${isIn ? 50_000 + at : 443}`,
    mapped: step.as === "IPv4 as IPv6",
  } satisfies FakeSocketRow;

  return { address, row };
};

const isSite = (port: number) => port === 80 || port === 443;

const cameOf = (
  step: Step & { do: "in" | "out" },
  address: string,
  isListening: boolean,
  isSilent: boolean
) => {
  const isMachine = ON_MACHINE.has(step.place);
  const isRead = isMachine || !isSilent;

  if (step.do === "out") {
    return { address, mustHide: false, mustTell: isRead } satisfies Came;
  }

  const isAtContainer = !isMachine || step.place === "relay";

  const isVisitor =
    isSite(step.port) || (isAtContainer && step.from === "public");

  const isSeenToBeIn = isListening || step.port < FIRST_LENT_PORT;

  return {
    address,
    mustHide: isVisitor && isSeenToBeIn,
    mustTell: !isVisitor && isRead,
  } satisfies Came;
};

const listening = (step: Step) =>
  step.do === "in"
    ? [{ local: `:: ${step.port}` }, { local: `0.0.0.0 ${step.port}` }]
    : [];

const played = (steps: readonly Step[]) => {
  const quiet = new Set(
    steps.flatMap((step) => (step.do === "quiet" ? [step.place] : []))
  );

  const docker = steps.findLast((step) => step.do === "docker")?.is ?? "here";
  const rows = new Map<Place, readonly FakeSocketRow[]>();

  const came = steps.flatMap((step, at) => {
    if (step.do !== "in" && step.do !== "out") {
      return [];
    }

    const { address, row } = rowOf(step, at);
    const isListening = !quiet.has(step.place);

    rows.set(step.place, [
      ...(rows.get(step.place) ?? []),
      ...(isListening ? listening(step) : []),
      row,
    ]);

    return [cameOf(step, address, isListening, docker === "silent")];
  });

  return { came, docker, rows };
};

const holderAt = (
  place: Place,
  at: number,
  sockets: readonly FakeSocketRow[]
) => {
  const shared = { sockets, pid: 100 + at, name: place };

  return (
    place === "nginx" || place === "sshd" || place === "relay"
      ? { ...shared, namespace: "machine", cgroup: inService(UNITS[place]) }
      : { ...shared, namespace: place }
  ) satisfies FakeHolder;
};

/**
 * What an answer says of who came in. Nobody's address is in it who came in at port 80 or 443, or
 * from the internet at a container, whoever holds the socket and whatever docker says. Every other
 * address that came in or was connected to is.
 */
export const visitors: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 1 + random.int(24) }, () =>
      STEPS[random.pick(DOES)](random)
    ),
  broken: async (steps) => {
    const { came, docker, rows } = played(steps);
    const m = makeMachine();

    holding(m, [
      { pid: 1, namespace: "machine", name: "systemd" },
      ...PLACES.map((place, at) => holderAt(place, at, rows.get(place) ?? [])),
    ]);

    if (docker !== "gone") {
      const pids = NAMES.map(
        ([place, name]) => [name, 100 + PLACES.indexOf(place)] as const
      );

      containing(m, Object.fromEntries(pids)).answers = docker === "here";
    }

    const { value: look } = await runWith(m, connectionsReader());

    const told = toldOf(remembering(null, look, 0), { steady: 0, wall: 0 });
    const answer = JSON.stringify([packed(told), told]);
    const isIn = ({ address }: Came) => answer.includes(`"${address}"`);

    if (came.some((each) => each.mustHide && isIn(each))) {
      return "it told a visitor's address";
    }

    return came.some((each) => each.mustTell && !isIn(each))
      ? "it left out an address that is nobody's who visits"
      : null;
  },
};
