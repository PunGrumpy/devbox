import { dlopen, FFIType } from "bun:ffi";
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";

const AT_FDCWD = -100;
const EXCHANGE = 2;

const [what, there = "", other = ""] = Bun.argv.slice(2);

const cString = (text: string) => Buffer.from(`${text}\0`);

const swap = () => {
  const { symbols } = dlopen("libc.so.6", {
    renameat2: {
      args: [
        FFIType.i32,
        FFIType.cstring,
        FFIType.i32,
        FFIType.cstring,
        FFIType.u32,
      ],
      returns: FFIType.i32,
    },
  });

  const [one, two] = [cString(there), cString(other)];

  for (;;) {
    symbols.renameat2(AT_FDCWD, one, AT_FDCWD, two, EXCHANGE);
  }
};

const PAUSE_MS = 3;

const save = () => {
  let gone = 0;
  let saves = 0;

  while (!existsSync(other)) {
    saves += 1;
    writeFileSync(`${there}.save`, `save ${saves}\n`);
    const fd = openSync(`${there}.save`, "r");
    renameSync(`${there}.save`, there);
    Bun.sleepSync(PAUSE_MS);

    if (fstatSync(fd).nlink === 0) {
      gone += 1;
    }

    closeSync(fd);
  }

  console.log(JSON.stringify({ gone }));
};

const link = () => {
  for (;;) {
    symlinkSync(other, `${there}.save`);
    renameSync(`${there}.save`, there);
    writeFileSync(`${there}.save`, "a file again\n");
    renameSync(`${there}.save`, there);
    rmSync(there, { force: true });
  }
};

if (what === "swap") {
  swap();
} else if (what === "link") {
  link();
} else {
  save();
}
