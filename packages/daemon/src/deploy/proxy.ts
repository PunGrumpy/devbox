import type { ProjectSpec } from "@devbox/machine/project.ts";

/** The container that answers on ports 80 and 443 and sends each domain to its project. */
export const PROXY = "devbox-proxy";

/**
 * The network `PROXY` starts on. Docker has no names for containers on its default one, and Caddy
 * remembers for some seconds where it looked names up, so one that started there answers a new
 * project's first visitors with 502. It sorts before every project's network, since docker publishes
 * a container's ports on the first of its networks by name: with another first, a project that
 * comes or goes would cut off the visitors of them all.
 */
export const PROXY_NETWORK = "devbox--proxy";

/** What `PROXY` runs. */
export const PROXY_IMAGE = "caddy:2-alpine";

/** The whole of `PROXY`'s Caddyfile, since each project has a file of its own beside it. */
export const CADDYFILE = "import sites/*.caddy\n";

/** The name of a release's container, and of the host `PROXY` reaches it at. */
export const containerOf = (project: string, release: string) =>
  `devbox-${project}-${release}`;

/** The Caddyfile that sends a project's domains to its release `release`. */
export const siteOf = (
  { domains, https, name, port }: ProjectSpec,
  release: string
) => {
  const sites = domains.map((domain) => (https ? domain : `http://${domain}`));

  return `${sites.join(", ")} {\n\treverse_proxy ${containerOf(name, release)}:${port}\n}\n`;
};

const DIAL = /"dial":\s*"(?<host>[a-z0-9-]+):\d+"/gu;

const releaseIn = (host: string, project: string) => {
  const prefix = containerOf(project, "");
  const release = host.startsWith(prefix) ? host.slice(prefix.length) : "";

  return /^\d+$/u.test(release) ? release : null;
};

const UPSTREAM = /^\treverse_proxy (?<host>[a-z0-9-]+):\d+$/mu;

/** The release of `project` that `site`, as `siteOf` wrote it, sends visitors to. */
export const filedIn = (site: string, project: string) =>
  releaseIn(UPSTREAM.exec(site)?.groups?.host ?? "", project);

/**
 * The release of `project` that Caddy sends visitors to, read from the configuration it runs with
 * now, `loaded`, and not from the file, since a daemon that stopped between the two left them apart.
 */
export const proxiedIn = (loaded: string, project: string) => {
  for (const { groups } of loaded.matchAll(DIAL)) {
    const release = releaseIn(groups?.host ?? "", project);

    if (release !== null) {
      return release;
    }
  }

  return null;
};
