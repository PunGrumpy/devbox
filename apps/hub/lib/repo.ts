const SSH = /^git@(?<host>[^:/]+):(?<path>.+)$/u;

/** Whether `url` names a repo by ssh, which its machine reads with a deploy key of its own. */
export const isSshRepo = (url: string) => SSH.test(url);

/** A repo's address as a machine takes it, and the branch a page of it was showing. */
export interface RepoAddress {
  readonly branch: string | null;
  readonly url: string;
}

const HAS_SCHEME = /^https?:\/\//iu;
const BARE_HOST = /^[\w-]+(?:\.[\w-]+)+\//u;

const ON_GITHUB =
  /^(?<url>https:\/\/github\.com\/[^/]+\/[^/]+)(?:\/(?:tree\/(?<branch>.+)|.*))?$/u;

const withScheme = (address: string) => {
  if (HAS_SCHEME.test(address)) {
    return address.replace(HAS_SCHEME, "https://");
  }

  return BARE_HOST.test(address) ? `https://${address}` : address;
};

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** The repo `typed` names: an address as git takes it, or as a browser shows a page of the repo. */
export const addressIn = (typed: string) => {
  const [shown = ""] = typed.trim().split(/[?#]/u);
  const address = withScheme(shown.replace(/\/$/u, ""));
  const { branch, url } = ON_GITHUB.exec(address)?.groups ?? {};

  return {
    branch: branch === undefined ? null : decoded(branch),
    url: url ?? address,
  } satisfies RepoAddress;
};

const WHOLE = /^(?:https:\/\/[^/\s]+\/|git@[^:/\s]+:)[^/\s]+\/[^/\s]/u;

/** Whether `url` goes as far as a repo of someone, and not only as far as its host or its owner. */
export const namesRepo = (url: string) => WHOLE.test(url);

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

/** Whether `url` stops at someone's page, on a host whose repos are all below one. */
export const isOnlyOwner = (url: string) =>
  HOSTS.has(hostAndPath(url).split("/")[0] ?? "") && !namesRepo(url);

/** The ssh address of the repo at `url`, by which a machine reads a private one. */
export const sshOf = (url: string) =>
  hostAndPath(url).replace(/^(?<host>[^/]+)\/(?<path>.+)$/u, "git@$1:$2.git");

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
