import { Host } from "@devbox/machine/host.ts";
import { Effect, Option } from "effect";

/** A local user as passwd names them: their name, uid and primary gid. */
export interface Account {
  readonly name: string;
  readonly uid: number;
  readonly gid: number;
}

const LOOKUP_MS = 5000;

const NUMBER = /^\d+$/u;

/**
 * The local user `name`, as `getent passwd` finds them, so a user from any source the machine's
 * name service reads counts. None when there is no such user.
 */
export const accountOf = (name: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run(["getent", "passwd", name], {
      timeoutMs: LOOKUP_MS,
    });

    const [line = ""] = ran.stdout.split("\n");
    const [found, , uid = "", gid = ""] = line.split(":");

    const named = ran.code === 0 && found === name;

    return named && NUMBER.test(uid) && NUMBER.test(gid)
      ? Option.some<Account>({ name, uid: Number(uid), gid: Number(gid) })
      : Option.none<Account>();
  });
