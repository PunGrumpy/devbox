import type { Machine } from "@/lib/machines";

/** What {@link dockerOn} finds: that Docker is there, that it is not, or that the report cannot say. */
export type DockerFound = "missing" | "there" | "unknown";

// WARNING: devboxd sends 200 services at most, so a full list may have left Docker out.
const MOST_SERVICES = 200;

const DOCKER = /docker/iu;

/**
 * Whether `machine` runs Docker, as far as its services tell. devboxd lists every loaded service
 * with the stopped ones last, so only a list that was not cut can say that Docker is missing. One
 * that is there and does not run may start when it is asked, or never, so that is `unknown`.
 */
export const dockerOn = ({ host }: Pick<Machine, "host">) => {
  const services = host?.services ?? [];

  const own = services.filter(
    ({ description, unit }) => DOCKER.test(unit) || DOCKER.test(description)
  );

  if (own.some(({ active }) => active === "active")) {
    return "there" satisfies DockerFound;
  }

  return own.length > 0 ||
    services.length === 0 ||
    services.length >= MOST_SERVICES
    ? ("unknown" satisfies DockerFound)
    : ("missing" satisfies DockerFound);
};

const APT_SYSTEMS: ReadonlySet<string> = new Set(["debian", "ubuntu"]);

/** What installs Docker on `machine`, or null where the page knows no command that does. */
export const dockerCommand = ({ host }: Pick<Machine, "host">) =>
  APT_SYSTEMS.has(host?.os?.id ?? "")
    ? "sudo apt-get install -y docker.io docker-buildx"
    : null;
