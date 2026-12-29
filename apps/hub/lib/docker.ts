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

const INSTALL = "https://docs.docker.com/engine/install";

// WARNING: Debian 12 and older have docker.io and no docker-buildx, so the whole apt line fails there.
const FIRST_DEBIAN = 13;

/** How Docker gets on a machine: by a command to run there, or by the page of Docker's that says. */
export type DockerInstall =
  | { readonly command: string }
  | { readonly page: string };

/** What installs Docker and git, which a project needs both of, on `machine`, with a command only where its own packages have all of it. */
export const dockerInstall: (
  machine: Pick<Machine, "host">
) => DockerInstall = ({ host }) => {
  const { id, version } = host?.os ?? { id: "", version: null };
  const isDebian = id === "debian";

  return id === "ubuntu" || (isDebian && Number(version ?? "") >= FIRST_DEBIAN)
    ? {
        command:
          "sudo apt-get update && sudo apt-get install -y docker.io docker-buildx git",
      }
    : { page: `${INSTALL}/${isDebian ? "debian/" : ""}` };
};
