import { baseOf, serviceBrand } from "@/lib/brands";
import type { Brand } from "@/lib/brands";
import { cpuGauge } from "@/lib/gauge";
import type { Gauge } from "@/lib/gauge";
import { formatMemory, sinceText } from "@/lib/host";
import type { Service } from "@/lib/host";

/** Where a service stands, as the filter sorts it: running, stopped, or needing the person. */
export type ServiceGroup = "running" | "stopped" | "problem";

/** Which services the list shows: all of them, or one group. */
export type ServiceFilter = "all" | ServiceGroup;

/** The filter's choices, in the order it offers them. */
export const SERVICE_FILTERS = [
  { key: "all", label: "All" },
  { key: "running", label: "Running" },
  { key: "stopped", label: "Stopped" },
  { key: "problem", label: "Problems" },
] as const satisfies readonly { key: ServiceFilter; label: string }[];

/** How the list is ordered: problems first, by name, or busiest by CPU or memory. */
export type ServiceSort = "need" | "name" | "cpu" | "memory";

/** The sorts the list offers. CPU and memory only where devboxd reports them. */
export const SERVICE_SORTS = [
  { key: "need", label: "Problems first", usage: false },
  { key: "name", label: "Name", usage: false },
  { key: "cpu", label: "CPU usage", usage: true },
  { key: "memory", label: "Memory", usage: true },
] as const satisfies readonly {
  key: ServiceSort;
  label: string;
  usage: boolean;
}[];

/** How a status dot looks: ink for one that runs, faint for one at rest, a ring or red for one that needs the person. */
export type Tone = "ok" | "idle" | "warning" | "urgent";

/** A service's state in one word, the group it counts in, and how its dot looks. */
export interface ServiceState {
  readonly group: ServiceGroup;
  readonly tone: Tone;
  readonly word: string;
}

const capital = (word: string) =>
  word === "" ? "Unknown" : `${word.charAt(0).toUpperCase()}${word.slice(1)}`;

/**
 * What systemd's active and sub states mean to a person: a failed unit and one systemd keeps
 * starting again after it crashed are problems, one that runs is running, and one that is stopped
 * or stopping is stopped. A oneshot that ran and exited, which systemd still calls active, runs
 * nothing, so it is Exited and counts with the stopped ones.
 */
export const stateOf = ({ active, sub }: Pick<Service, "active" | "sub">) => {
  if (active === "failed") {
    return {
      group: "problem",
      tone: "urgent",
      word: "Failed",
    } satisfies ServiceState;
  }

  if (active === "activating") {
    return sub === "auto-restart"
      ? ({
          group: "problem",
          tone: "warning",
          word: "Restarting",
        } satisfies ServiceState)
      : ({
          group: "running",
          tone: "idle",
          word: "Starting",
        } satisfies ServiceState);
  }

  if (active === "active" && sub === "exited") {
    return {
      group: "stopped",
      tone: "idle",
      word: "Exited",
    } satisfies ServiceState;
  }

  if (active === "active" || active === "reloading") {
    return {
      group: "running",
      tone: "ok",
      word: active === "reloading" ? "Reloading" : capital(sub || "running"),
    } satisfies ServiceState;
  }

  return {
    group: "stopped",
    tone: "idle",
    word: active === "inactive" ? "Stopped" : capital(active),
  } satisfies ServiceState;
};

/** A service's memory as a cell says it: `380 MiB`, and `of 16 GiB` under it where the machine's total is known. */
export interface MemoryText {
  readonly of: string | null;
  readonly value: string;
}

/** How long a service has run, or for a stopped or failed one how long it has been so. */
export interface SinceText {
  readonly running: boolean;
  readonly text: string;
}

/** One row of the Services table, with everything it shows already worked out. */
export interface ServiceRow {
  readonly brand: Brand;
  /** Its CPU as a gauge, or null where devboxd has no reading for it, such as a stopped service. */
  readonly cpu: Gauge | null;
  readonly description: string;
  /** The line under its name: what kind of thing it is, or systemd's description of it. */
  readonly line: string;
  readonly memory: MemoryText | null;
  /** The unit without `.service`, as the row names it. */
  readonly name: string;
  readonly pid: number | null;
  /**
   * Each port it listens on once, lowest first, such as `:5432`, or null where devboxd could not
   * list the machine's sockets, which is not the same as a service that listens on none.
   */
  readonly ports: readonly string[] | null;
  /** Each socket it listens on, such as `53/udp`. */
  readonly sockets: readonly string[];
  readonly restarts: number;
  readonly since: SinceText | null;
  readonly state: ServiceState;
  readonly unit: string;
}

const lineOf = (brand: Brand, base: string, description: string) => {
  if (brand.kind === null) {
    return description === "" ? "systemd service" : description;
  }

  return brand.mark === null || brand.name.toLowerCase() === base.toLowerCase()
    ? brand.kind
    : `${brand.name} · ${brand.kind}`;
};

const portsOf = (ports: Service["ports"]) => {
  const sorted = (ports ?? []).toSorted(
    (left, right) =>
      left.port - right.port || left.protocol.localeCompare(right.protocol)
  );

  return {
    ports:
      ports === undefined
        ? null
        : [...new Set(sorted.map(({ port }) => `:${port}`))],
    sockets: sorted.map(({ port, protocol }) => `${port}/${protocol}`),
  };
};

/** What a service's usage is measured against: its machine's cores and memory, null where not known. */
export interface MachineSize {
  readonly cores: number | null;
  readonly memory: number | null;
}

/** One service as a row draws it, with its machine's size to measure its own usage against. */
export const rowOf = (service: Service, size: MachineSize, now: number) => {
  const brand = serviceBrand(service.unit);
  const name = service.unit.replace(/\.service$/u, "");
  const state = stateOf(service);
  const since = sinceText(service, now);

  return {
    brand,
    cpu:
      service.cpu === null ||
      service.cpu === undefined ||
      state.group !== "running"
        ? null
        : cpuGauge(service.cpu, size.cores),
    description: service.description,
    line: lineOf(brand, baseOf(service.unit), service.description),
    memory:
      service.memory === null || service.memory === undefined
        ? null
        : {
            of:
              size.memory === null || size.memory <= 0
                ? null
                : `of ${formatMemory(size.memory)}`,
            value: formatMemory(service.memory),
          },
    name,
    pid: service.pid ?? null,
    ...portsOf(service.ports),
    restarts: service.restarts,
    since:
      since === null
        ? null
        : { running: state.group === "running", text: since },
    state,
    unit: service.unit,
  } satisfies ServiceRow;
};

/**
 * Whether a host's devboxd reports each service's CPU, memory and ports. One too old sends none
 * of them on any service, which is not the same as a service with no reading.
 */
export const reportsUsage = ({ services }: { services: readonly Service[] }) =>
  services.some(
    (service) =>
      service.cpu !== undefined ||
      service.memory !== undefined ||
      service.ports !== undefined
  );

/**
 * Whether devboxd could list the machine's sockets. One new enough to send each service's usage
 * gives every service its ports where `ss` answered and none where it did not, and then sends an
 * empty list of listening ports too, which is not a machine that listens on nothing. One too old to
 * send usage lists its ports all the same.
 */
export const listedSockets = (host: { services: readonly Service[] }) =>
  !reportsUsage(host) ||
  host.services.some((service) => service.ports !== undefined);

/**
 * What the Services section says beside its title: how many services, and what the table leaves out
 * and why, where devboxd is too old to send usage or could not list the machine's sockets.
 */
export const servicesNote = (count: number, usage: boolean, ports: boolean) => {
  if (!usage) {
    return `${count} system services. This devboxd is too old to send each one's CPU, memory and ports.`;
  }

  return ports
    ? `${count} system services`
    : `${count} system services. devboxd could not list this machine's sockets, so no service's ports are shown.`;
};

const collator = new Intl.Collator("en", { numeric: true });

const holds = (text: string, query: string) =>
  text.toLowerCase().includes(query.trim().toLowerCase());

const found = (service: Service, query: string) => {
  const { kind, name } = serviceBrand(service.unit);

  return [service.unit, service.description, name, kind ?? ""].some((text) =>
    holds(text, query)
  );
};

const NEED = { problem: 0, running: 1, stopped: 2 } satisfies Record<
  ServiceGroup,
  number
>;

const URGENCY = { idle: 2, ok: 2, urgent: 0, warning: 1 } satisfies Record<
  Tone,
  number
>;

const usageOf = (service: Service, key: "cpu" | "memory") =>
  service[key] ?? Number.NEGATIVE_INFINITY;

const ORDER = {
  cpu: (left, right) => usageOf(right, "cpu") - usageOf(left, "cpu"),
  memory: (left, right) => usageOf(right, "memory") - usageOf(left, "memory"),
  name: () => 0,
  need: (left, right) => {
    const one = stateOf(left);
    const other = stateOf(right);

    return (
      NEED[one.group] - NEED[other.group] ||
      URGENCY[one.tone] - URGENCY[other.tone]
    );
  },
} satisfies Record<ServiceSort, (left: Service, right: Service) => number>;

/** How many services each choice of the filter shows. */
export const countsOf = (services: readonly Service[]) => {
  const counts = { all: services.length, problem: 0, running: 0, stopped: 0 };

  for (const service of services) {
    counts[stateOf(service).group] += 1;
  }

  return counts satisfies Record<ServiceFilter, number>;
};

interface Shown {
  readonly filter: ServiceFilter;
  readonly query: string;
  readonly sort: ServiceSort;
}

/**
 * The rows a Services table shows: those in the group `filter` keeps whose unit, description,
 * brand or kind holds `query`, in any case, ordered by `sort` and by name within a tie, so the order holds from
 * one report to the next. `size` is the machine's, which each row's usage is measured against.
 */
export const serviceRows = (
  services: readonly Service[],
  { filter, query, sort }: Shown,
  size: MachineSize,
  now: number
) =>
  services
    .filter(
      (service) =>
        (filter === "all" || stateOf(service).group === filter) &&
        found(service, query)
    )
    .toSorted(
      (left, right) =>
        ORDER[sort](left, right) || collator.compare(left.unit, right.unit)
    )
    .map((service) => rowOf(service, size, now));
