import type { Machine } from "@/lib/machines";

const VERSION =
  /^v?(?<core>\d+(?:\.\d+)*)(?:-(?<pre>[0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u;

const NUMERIC = /^\d+$/u;

const parseVersion = (text: string) => {
  const groups = VERSION.exec(text.trim())?.groups;

  if (groups?.core === undefined) {
    return null;
  }

  return {
    core: groups.core.split(".").map(Number),
    pre: groups.pre?.split(".") ?? [],
  };
};

const comparePart = (a: string, b: string) => {
  const aNumber = NUMERIC.test(a);
  const bNumber = NUMERIC.test(b);

  if (aNumber && bNumber) {
    return Number(a) - Number(b);
  }

  if (aNumber !== bNumber) {
    return aNumber ? -1 : 1;
  }

  return a < b ? -1 : Number(a > b);
};

const comparePre = (a: readonly string[], b: readonly string[]) => {
  if (a.length === 0 || b.length === 0) {
    return b.length - a.length;
  }

  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    const order = comparePart(a[index] ?? "", b[index] ?? "");

    if (order !== 0) {
      return order;
    }
  }

  return a.length - b.length;
};

/**
 * How version `a` orders against `b`, below zero when it is older, or null when either is not a
 * version: dotted numbers with an optional leading `v`, then a prerelease such as
 * `-nightly.20261202.5597`, ordered as semver orders them.
 */
export const compareVersions = (a: string, b: string) => {
  const left = parseVersion(a);
  const right = parseVersion(b);

  if (left === null || right === null) {
    return null;
  }

  for (
    let index = 0;
    index < Math.max(left.core.length, right.core.length);
    index += 1
  ) {
    const order = (left.core[index] ?? 0) - (right.core[index] ?? 0);

    if (order !== 0) {
      return order;
    }
  }

  return comparePre(left.pre, right.pre);
};

/** Whether `latest` is a higher version of T3 Code than the machine runs. Unreadable versions raise nothing. */
export const needsUpdate = (machine: Machine, latest: string | null) => {
  const version = machine.t3?.version ?? null;

  if (latest === null || version === null) {
    return false;
  }

  return (compareVersions(latest, version) ?? 0) > 0;
};
