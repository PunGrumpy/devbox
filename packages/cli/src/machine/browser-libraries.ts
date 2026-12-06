import { Effect } from "effect";

import { Output } from "../output.ts";
import { Host } from "./host.ts";

const BROWSER_PACKAGES = [
  "libnss3",
  "libglib2.0-0",
  "libatk1.0-0",
  "libatk-bridge2.0-0",
  "libatspi2.0-0",
  "libdbus-1-3",
  "libx11-6",
  "libxcb1",
  "libxcomposite1",
  "libxdamage1",
  "libxext6",
  "libxfixes3",
  "libxrandr2",
  "libxkbcommon0",
  "libgbm1",
  "libasound2",
  "libcairo2",
  "libcups2",
  "libpango-1.0-0",
  "libexpat1",
  "fontconfig",
  "fonts-liberation",
];

export const browserLibraries = Effect.gen(function* () {
  const host = yield* Host;
  const out = yield* Output;

  if (!(yield* host.which("apt-get"))) {
    return yield* out.log("browser: no apt-get, skipped");
  }

  const packages = yield* Effect.forEach(BROWSER_PACKAGES, (name) =>
    Effect.map(host.run(["apt-cache", "policy", `${name}t64`]), (policy) =>
      /Candidate: (?!\(none\))/u.test(policy.stdout) ? `${name}t64` : name
    )
  );

  if ((yield* host.run(["dpkg", "-s", ...packages])).code === 0) {
    return yield* out.log("browser: libraries present");
  }

  const update = yield* host.run(["sudo", "-n", "apt-get", "update", "-qq"], {
    inherit: true,
  });

  const install =
    update.code === 0
      ? yield* host.run(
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
          { inherit: true }
        )
      : update;

  yield* install.code === 0
    ? out.log("browser: libraries installed")
    : out.warn(
        `browser: apt-get failed with exit ${install.code}; T3's browser preview may not start`
      );
});
