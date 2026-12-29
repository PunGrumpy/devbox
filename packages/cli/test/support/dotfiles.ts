import type { DotFile, DotSet } from "@devbox/machine/dotfiles.ts";

/** A file of a made-up set, which nobody runs unless `given` says so. */
export const dotFile = (
  path: string,
  text = "made up\n",
  given: Partial<DotFile> = {}
) => ({ path, text, runs: false, ...given }) satisfies DotFile;

/** A made-up set of `files` alone, with the lists `given` names. */
export const dotSet = (
  files: readonly DotFile[] = [],
  given: Partial<DotSet> = {}
) => ({ files, agents: [], skills: [], tools: [], ...given }) satisfies DotSet;

const made = (prefix: string, rest: string) => [prefix, rest].join("");

/** A key with the shape of GitHub's, which opens nothing. */
export const MADE_UP_KEY = made("ghp_", "a1B2".repeat(9));

const AWS_KEY = made("AKIA", "Q3EXAMPLE7EXAMPL");
const SLACK_KEY = made("xoxb", "-1234567890-abcdefABCDEF1234");
const AGENT_KEY = made("sk-ant-", `api03-${"x9Yz".repeat(8)}`);

/** Paths no set may hold, each with the words that say why. The page, the hub and the machine refuse the same ones. */
export const REFUSED_PATHS: readonly (readonly [path: string, why: string])[] =
  [
    ["/etc/profile", "not a path under home"],
    ["../outside", "not a path under home"],
    [".config/../../outside", "not a path under home"],
    ["./.zshrc", "not a path under home"],
    [".config//made-up", "not a path under home"],
    [".config/", "not a path under home"],
    ["", "not a path under home"],
    [".config/made\nup", "does not show"],
    [".config/made\u0000up", "does not show"],
    [".s\u200Bsh/config", "does not show"],
    [".ssh/config", "SSH keys stay"],
    [".ssh", "SSH keys stay"],
    [".SSH/authorized_keys", "SSH keys stay"],
    [".\u017F\u017Fh/config", "SSH keys stay"],
    [".\u00DFh/config", "SSH keys stay"],
    [".claude/settings.json", "sign-in"],
    [".claude.json", "sign-in"],
    [".codex/auth.json", "sign-in"],
    [".config/gh/hosts.yml", "sign-in"],
    [".Config/GH/hosts.yml", "sign-in"],
    [".netrc", "sign-in"],
    [".npmrc", "sign-in"],
    [".aws/credentials", "sign-in"],
    [".docker/config.json", "sign-in"],
    [".kube/config", "sign-in"],
    [".gnupg/gpg.conf", "sign-in"],
    [".git-credentials", "sign-in"],
    [".config/git/credentials", "sign-in"],
    [".agent-accounts/made-up/auth.json", "sign-in"],
    [".gemini/oauth_creds.json", "sign-in"],
    [".local/share/opencode/auth.json", "sign-in"],
    [".config/gcloud/application_default_credentials.json", "sign-in"],
    [".azure/msal_token_cache.json", "sign-in"],
    [".pypirc", "sign-in"],
    [".pgpass", "sign-in"],
    [".vault-token", "sign-in"],
    [".cargo/credentials", "sign-in"],
    [".cargo/credentials.toml", "sign-in"],
    [".terraform.d/credentials.tfrc.json", "sign-in"],
    [".config/op/config", "sign-in"],
    [".config/rclone/rclone.conf", "sign-in"],
    [".config/systemd/user/made-up.service", "starts programs"],
    [".local/share/systemd/user/made-up.service", "starts programs"],
    [".config/autostart/made-up.desktop", "starts programs"],
    ["Library/LaunchAgents/made-up.plist", "starts programs"],
    [".config/environment.d/made-up.conf", "every program starts with"],
    [".pam_environment", "every program starts with"],
    [".t3/userdata/settings.json", "T3 Code's"],
    [".config/devbox/machine.json", "devbox's"],
    [".local/state/devbox/made-up", "devbox's"],
    [".devbox-logs/setup.json", "devbox's"],
    [".DEVBOX", "devbox's"],
    [".ZSHRC", "write it as .zshrc"],
    ["agents.md", "write it as AGENTS.md"],
    [`.config/${"a".repeat(256)}`, "too long"],
    [`${"made-up/".repeat(70)}file`, "too long"],
  ];

/** Lines no set may hold, each with the kind of secret it looks like and the text nobody may repeat. */
export const REFUSED_LINES = [
  [`export X_TOKEN=${MADE_UP_KEY}`, "a GitHub token", MADE_UP_KEY],
  [
    `alias p="curl -H 'authorization: bearer ${AWS_KEY}'"`,
    "an AWS access key",
    AWS_KEY,
  ],
  [`slack=${SLACK_KEY}`, "a Slack token", SLACK_KEY],
  [
    "-----BEGIN OPENSSH PRIVATE KEY-----bWFkZS11cA",
    "a private key",
    "bWFkZS11cA",
  ],
  [
    "psql postgres://app:s3cretpw@db.example.test/app",
    "a password in an address",
    "s3cretpw",
  ],
  [`export ANTHROPIC=${AGENT_KEY}`, "an OpenAI or Anthropic key", AGENT_KEY],
] as const;
