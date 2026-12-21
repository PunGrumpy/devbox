import packageJson from "../package.json" with { type: "json" };

declare global {
  var DEVBOXD_VERSION: string | undefined;
}

/**
 * The version this devboxd says it is. A release build puts its tag's version in place of
 * `globalThis.DEVBOXD_VERSION` with `--define`, so the tag is the one place a released version is
 * written. Every other build says package.json's.
 */
export const VERSION = globalThis.DEVBOXD_VERSION ?? packageJson.version;
