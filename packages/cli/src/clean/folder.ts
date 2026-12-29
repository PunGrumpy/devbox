import { lstatSync, readFileSync, realpathSync } from "node:fs";

/** What `read` gives, or null where the file system says no. */
export const orNull = <A>(read: () => A) => {
  try {
    return read();
  } catch {
    return null;
  }
};

export const textOf = (file: string) =>
  orNull(() => readFileSync(file, "utf-8"));

/** `file` itself, and not what a link there points at. */
export const itself = (file: string) =>
  orNull(() => lstatSync(file, { throwIfNoEntry: false }) ?? null);

export const isFolder = (dir: string) => itself(dir)?.isDirectory() === true;

export const realOf = (dir: string) => orNull(() => realpathSync(dir)) ?? dir;

export const isIn = (file: string, dir: string) =>
  file === dir || file.startsWith(dir === "/" ? dir : `${dir}/`);
