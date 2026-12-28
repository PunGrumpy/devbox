/** What installs `packages` with apt, in order, as a user with passwordless sudo. */
export const aptInstall = (packages: readonly string[]) => [
  ["sudo", "-n", "apt-get", "update", "-qq"],
  [
    "sudo",
    "-n",
    "env",
    "DEBIAN_FRONTEND=noninteractive",
    "apt-get",
    "install",
    "-y",
    "-qq",
    "--no-install-recommends",
    ...packages,
  ],
];
