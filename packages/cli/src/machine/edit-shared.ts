import { dlopen, FFIType, ptr } from "bun:ffi";
import { randomBytes } from "node:crypto";

import { Effect, FileSystem, Result } from "effect";

const PATH = FFIType.ptr;
const FROM_HERE = -100;
const EXCHANGE = 2;

const inC = (text: string) => ptr(Buffer.from(`${text}\0`));

const exchangers = {
  linux: () => {
    const { symbols } = dlopen("libc.so.6", {
      renameat2: {
        args: [FFIType.i32, PATH, FFIType.i32, PATH, FFIType.u32],
        returns: FFIType.i32,
      },
    });

    return (a: string, b: string) =>
      symbols.renameat2(FROM_HERE, inC(a), FROM_HERE, inC(b), EXCHANGE) === 0;
  },
  darwin: () => {
    const { symbols } = dlopen("libSystem.B.dylib", {
      renamex_np: {
        args: [PATH, PATH, FFIType.u32],
        returns: FFIType.i32,
      },
    });

    return (a: string, b: string) =>
      symbols.renamex_np(inC(a), inC(b), EXCHANGE) === 0;
  },
};

/** Puts each of two files where the other was, at once, and says whether this system could. */
export const exchangeFiles = (a: string, b: string) => {
  try {
    if (process.platform !== "linux" && process.platform !== "darwin") {
      return false;
    }

    return exchangers[process.platform]()(a, b);
  } catch {
    return false;
  }
};

/**
 * Changes `file`, which another program writes whole whenever it likes, and gives back whether there
 * was anything to change. The new text takes the file's place in one step that hands back what was
 * there, so a text the other program wrote in the meantime is seen, and `edit` runs on that one in
 * turn. `edit` gives back the text it got when it has nothing to change. Where the system cannot
 * exchange two files, the file is read once more right before the new text replaces it.
 */
export const editShared = <E>(
  file: string,
  edit: (text: string) => Result.Result<string, E>,
  exchange: typeof exchangeFiles = exchangeFiles
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const target = yield* fs.realPath(file);
    const temp = `${target}.${randomBytes(9).toString("base64url")}`;
    const mode = (yield* fs.stat(target)).mode % 0o1000;

    const put = (text: string, expected: string) =>
      Effect.gen(function* () {
        yield* fs.writeFileString(temp, text, { mode });
        yield* fs.chmod(temp, mode);
        const now = yield* fs.readFileString(target);

        if (now !== expected) {
          return { out: now, there: now };
        }

        if (yield* Effect.sync(() => exchange(temp, target))) {
          return { out: yield* fs.readFileString(temp), there: text };
        }

        yield* fs.rename(temp, target);

        return { out: now, there: text };
      });

    const first = yield* fs.readFileString(target);
    let from = first;
    let there = first;
    let next = yield* Effect.fromResult(edit(first));

    if (next === first) {
      return false;
    }

    return yield* Effect.gen(function* () {
      for (;;) {
        const placed = yield* put(next, there);

        if (placed.out === there) {
          return true;
        }

        from = placed.out;
        ({ there } = placed);
        const edited = edit(from);

        if (Result.isFailure(edited)) {
          yield* there === from ? Effect.void : put(from, there);

          return yield* Effect.fail(edited.failure);
        }

        if (edited.success === there) {
          return false;
        }

        next = edited.success;
      }
    }).pipe(
      Effect.ensuring(fs.remove(temp, { force: true }).pipe(Effect.ignore))
    );
  });
