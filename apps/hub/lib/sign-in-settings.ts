/** The address a GitHub OAuth app sends the browser back to, for a hub opened at `origin`. */
export const githubCallbackUrl = (origin: string) =>
  `${origin}/api/auth/callback/github`;

/** The four settings that turn on GitHub sign-in, each with what it is and, for HUB_URL, its value. */
export const githubSettings = (origin: string) =>
  [
    {
      about: "The address you open the hub at, which is this page’s.",
      name: "HUB_URL",
      value: origin,
    },
    {
      about: "The Client ID on the OAuth app’s page.",
      name: "GITHUB_CLIENT_ID",
      value: "",
    },
    {
      about: "A client secret you generate on the OAuth app’s page.",
      name: "GITHUB_CLIENT_SECRET",
      value: "",
    },
    {
      about:
        "The numeric ids of the GitHub accounts that own the hub first, separated by commas.",
      name: "HUB_GITHUB_USERS",
      value: "",
    },
  ] as const;

/** The settings as lines to copy into the hub's env file. */
export const githubSettingsText = (origin: string) =>
  githubSettings(origin)
    .map(({ name, value }) => `${name}=${value}`)
    .join("\n");
