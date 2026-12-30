import path from "node:path";

import { listsHere } from "@devbox/daemon/chosen.ts";
import { addsToLists, readCopy, withAdded } from "@devbox/daemon/copy.ts";
import { ACCOUNTS_DIR } from "@devbox/machine/accounts.ts";
import type { AccountToAdd } from "@devbox/machine/accounts.ts";
import { t3Here } from "@devbox/machine/apps.ts";
import { lastSetUp, machineFile } from "@devbox/machine/config.ts";
import { UsageError } from "@devbox/machine/errors.ts";
import { Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { inWords, Output } from "@devbox/machine/output.ts";
import { absolutePath, exists } from "@devbox/machine/paths.ts";
import { recordedServer } from "@devbox/machine/t3-process.ts";
import { writeNew } from "@devbox/machine/write-whole.ts";
import { Effect, FileSystem, Option, Result, Schema } from "effect";
import { Command } from "effect/cli";

import { pipedIn } from "../stdin.ts";
import { editShared } from "./edit-shared.ts";
import { placeLink } from "./home-links.ts";
import { linkSkills } from "./link-skills.ts";
import { t3SettingsPath } from "./plan.ts";
import { linkInstructions } from "./setup.ts";
import { accountsIn, settingsWith, withAccounts } from "./t3-accounts.ts";

/** What stopped a copy, or what of it this machine could not take. */
export class CopyFailed extends Schema.TaggedError<CopyFailed>()("CopyFailed", {
  message: Schema.String,
  hint: Schema.optional(Schema.String),
}) {}

const MOST_CHARS = 16 * 1024;
const LOOK_MS = 100;
const QUIET_LOOKS = 20;
const MOST_LOOKS = 100;

const namesOf = (accounts: readonly AccountToAdd[]) =>
  inWords(accounts.map(({ name }) => name));

const homeFor = (home: string, { id }: AccountToAdd) =>
  path.join(home, ACCOUNTS_DIR, id);

const makeHomes = (
  home: string,
  data: string,
  accounts: readonly AccountToAdd[]
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const all = path.join(home, ACCOUNTS_DIR);

    if (data !== home && !(yield* exists(all))) {
      yield* placeLink({ path: all, target: path.join(data, ACCOUNTS_DIR) });
    }

    return yield* Effect.filter(accounts, (account) =>
      fs
        .makeDirectory(homeFor(home, account), { recursive: true, mode: 0o700 })
        .pipe(
          Effect.as(true),
          Effect.orElseSucceed(() => false)
        )
    );
  });

const settingsNow = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return (yield* exists(file))
      ? Option.some(yield* fs.readFileString(file))
      : Option.none<string>();
  });

// WARNING: a T3 Code that runs may be saving what it read a moment before, which takes out what was just added, so this looks again until the accounts have stayed for a while.
const addToSettings = (
  file: string,
  running: boolean,
  accounts: readonly AccountToAdd[]
) =>
  Effect.gen(function* () {
    const add = Effect.gen(function* () {
      return (
        (!(yield* exists(file)) &&
          (yield* writeNew(file, settingsWith(accounts)))) ||
        (yield* editShared(file, (text) => withAccounts(text, accounts)))
      );
    });

    yield* add;
    let quiet = running ? 0 : QUIET_LOOKS;
    let looks = 0;

    while (quiet < QUIET_LOOKS) {
      if (looks === MOST_LOOKS) {
        return yield* new CopyFailed({
          message: `T3 Code took ${namesOf(accounts)} out of its settings again each time`,
          hint: "nothing else changed. Add the account in T3 Code's own settings on this machine",
        });
      }

      yield* Effect.sleep(LOOK_MS);
      looks += 1;
      quiet = (yield* add) ? 0 : quiet + 1;
    }
  });

const accountsThere = (file: string) =>
  Effect.flatMap(settingsNow(file), (text) =>
    Effect.fromResult(accountsIn(Option.getOrElse(text, () => "{}")))
  );

const Machine = Schema.fromJsonString(
  Schema.Struct({ data: Schema.String, baseDir: Schema.String })
);

const addAccounts = (home: string, accounts: readonly AccountToAdd[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    const machine = yield* fs
      .readFileString(machineFile(home))
      .pipe(Effect.flatMap(Schema.decodeUnknownEffect(Machine)));

    const baseDir = absolutePath(machine.baseDir);
    const data = absolutePath(machine.data);

    if ((yield* t3Here(data)) === "none") {
      return yield* new CopyFailed({
        message: `T3 Code is not on this machine, so ${namesOf(accounts)} cannot be set up`,
        hint: "copy T3 Code too, and the accounts come with it",
      });
    }

    const file = t3SettingsPath(baseDir);
    const there = yield* accountsThere(file);

    const hasOf = ({ id }: AccountToAdd) => there.get(id.toLowerCase());

    const here = accounts.filter(
      (account) =>
        hasOf(account)?.id === account.id &&
        hasOf(account)?.driver === account.driver
    );

    const missing = accounts.filter((account) => hasOf(account) === undefined);

    if (here.length > 0) {
      yield* out.log(
        `accounts: here already, and left as they are: ${namesOf(here)}`
      );
    }

    const ready = yield* makeHomes(home, data, missing);

    if (ready.length > 0) {
      const server = yield* recordedServer(
        path.join(baseDir, "userdata", "server-runtime.json")
      );

      yield* addToSettings(file, Option.isSome(server), ready);
      yield* out.log(`accounts: added ${namesOf(ready)} to T3 Code`);
      yield* linkInstructions({ baseDir, data }, home);
      yield* linkSkills({ baseDir, data }, home, true);
    }

    const left = accounts.flatMap((account) => {
      if (here.includes(account) || ready.includes(account)) {
        return [];
      }

      return [
        missing.includes(account)
          ? `${account.name}, since ${homeFor(home, account)} cannot be its folder`
          : `${account.name}, since T3 Code has another account here by the id ${account.id}`,
      ];
    });

    if (left.length > 0) {
      return yield* new CopyFailed({
        message: `not every account came along: ${left.join("; ")}`,
        hint: "what is here stays as it was. Add the account in T3 Code's own settings on this machine",
      });
    }
  });

/**
 * Adds what another machine has to this one, as the hub asks for it on stdin: the lists through
 * `devbox up` with the flags of its last run, then the agent accounts, which need the T3 Code it
 * installs. Each account signs in to a home of its own, made for its owner alone. It takes nothing off
 * and changes nothing that is there: an account by the same id keeps its name, colour, home and login.
 */
export const copy = Command.make("copy", {}, () =>
  Effect.gen(function* () {
    const { home } = yield* Locations;
    const host = yield* Host;
    const asked = readCopy(yield* pipedIn(MOST_CHARS));

    if (Result.isFailure(asked)) {
      return yield* new UsageError({
        message: asked.failure,
        hint: "the hub's page starts a copy. Nobody has to run this by hand",
      });
    }

    const { accounts, add, restart } = asked.success;
    const setUp = yield* lastSetUp(home);

    if (Option.isNone(setUp)) {
      return yield* new CopyFailed({
        message: "devbox up has not recorded how it set this machine up",
        hint: "run `devbox up` with this machine's flags once",
      });
    }

    if (addsToLists(add)) {
      const up = withAdded(setUp.value.up, yield* listsHere(home), add);

      const ran = yield* host.run(
        [...host.self, "up", ...up, restart ? "--restart" : "--no-restart"],
        { inherit: true }
      );

      if (ran.code !== 0) {
        return yield* new CopyFailed({
          message: `devbox up ended with status ${ran.code}`,
          hint:
            accounts.length === 0
              ? undefined
              : "the accounts come after it, so none was added yet",
        });
      }
    }

    if (accounts.length > 0) {
      yield* addAccounts(home, accounts);
    }
  })
).pipe(
  Command.withDescription(
    "Add the agents, apps, tools, skills and agent accounts the hub names on stdin to this machine, and take nothing off. The hub's page runs it to copy a setup from another machine"
  )
);
