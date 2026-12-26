import { shellQuote } from "@devbox/machine/settings.ts";

import type { Blueprint, Dotfiles } from "./blueprint.ts";

/**
 * What stands in a cloud-config for the one-time join code, which Terraform puts there. No field of
 * a blueprint takes a `<`, so nothing a person wrote is taken for it.
 */
export const JOIN_MARK = "<DEVBOX_JOIN>";

const DAEMON_SH =
  "https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh";

const DAEMON_FILE = "/run/devbox-daemon.sh";

const NEEDED = ["ca-certificates", "curl", "git"];

const enrolling = ({ url, trust, ops }: Blueprint["hub"]) => {
  const flags = [
    `--hub ${shellQuote(url)}`,
    `--trust=${shellQuote(trust)}`,
    ...(ops === undefined || ops.length === 0
      ? []
      : [`--ops ${ops.join(",")}`]),
  ].join(" ");

  const enroll = [
    `curl -fsSL --proto '=https' -o ${DAEMON_FILE} ${DAEMON_SH}`,
    `DEVBOX_JOIN='${JOIN_MARK}' sh ${DAEMON_FILE} ${flags}`,
  ].join(" && ");

  return `for n in 1 2 3 4 5; do ${enroll} && break; sleep 10; done; rm -f ${DAEMON_FILE}`;
};

const placing = (dotfiles: Dotfiles) =>
  dotfiles.kind === "chezmoi"
    ? `curl -fsSL https://get.chezmoi.io -o "$HOME/.chezmoi-install" && sh "$HOME/.chezmoi-install" -b "$HOME/.local/bin" init --apply ${dotfiles.repo}; rm -f "$HOME/.chezmoi-install"`
    : `git clone --depth 1 ${dotfiles.repo} "$HOME/.dotfiles" && cd "$HOME/.dotfiles" && ./${dotfiles.run}`;

/**
 * The cloud-config for a machine's first boot. It joins the hub before it does anything slower,
 * since the join code runs out in ten minutes, and each line runs whether or not the one before it
 * worked, so a broken dotfiles repo still leaves a machine the hub sees. It is JSON, which cloud-init
 * reads as the YAML it is, so nothing in a blueprint can end a string early.
 */
export const cloudConfigOf = (blueprint: Blueprint) => {
  const { dotfiles, hub, name, packages = [], sshKeys, user } = blueprint;

  const config = {
    hostname: name,
    preserve_hostname: false,
    ssh_pwauth: false,
    disable_root: true,
    users: [
      {
        name: user,
        shell: "/bin/bash",
        groups: ["sudo"],
        sudo: "ALL=(ALL) NOPASSWD:ALL",
        lock_passwd: true,
        ssh_authorized_keys: sshKeys,
      },
    ],
    package_update: true,
    packages: [...new Set([...NEEDED, ...packages])],
    runcmd: [
      enrolling(hub),
      ...(dotfiles === undefined
        ? []
        : [`runuser -l ${user} -c ${shellQuote(placing(dotfiles))}`]),
    ],
  };

  return `#cloud-config\n${JSON.stringify(config, null, 2)}\n`;
};
