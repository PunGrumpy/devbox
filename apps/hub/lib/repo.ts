const SSH = /^git@(?<host>[^:/]+):(?<path>.+)$/u;

/** Whether `url` names a repo by ssh, which its machine reads with a deploy key of its own. */
export const isSshRepo = (url: string) => SSH.test(url);

/** A repo's host and path, however its address is written, such as `github.com/example/web`. */
export const hostAndPath = (url: string) => {
  const ssh = SSH.exec(url)?.groups;

  return (
    ssh === undefined
      ? url.replace(/^https?:\/\//u, "")
      : `${ssh.host ?? ""}/${ssh.path ?? ""}`
  ).replace(/\.git$/u, "");
};

interface GitHost {
  readonly keys: string;
  readonly name: string;
}

const HOSTS = new Map<string, GitHost>([
  ["codeberg.org", { keys: "/settings/keys", name: "Codeberg" }],
  ["github.com", { keys: "/settings/keys/new", name: "GitHub" }],
  ["gitlab.com", { keys: "/-/settings/repository", name: "GitLab" }],
]);

/** Where a person reads the repo at `url`, or null for one named by ssh on a host the page does not know. */
export const repoPage = (url: string) => {
  const place = hostAndPath(url);
  const [host = ""] = place.split("/");

  return !isSshRepo(url) || HOSTS.has(host) ? `https://${place}` : null;
};

/** Where the host of the repo at `url` takes a deploy key, and its name, or null when the page does not know it. */
export const keysPage = (url: string) => {
  const place = hostAndPath(url);
  const host = HOSTS.get(place.split("/")[0] ?? "");

  return host === undefined
    ? null
    : { href: `https://${place}${host.keys}`, name: host.name };
};
