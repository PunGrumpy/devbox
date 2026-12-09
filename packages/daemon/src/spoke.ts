import type http from "node:http";

import type { BoardRead } from "@devbox/machine/board-read.ts";
import {
  BindHost,
  hubUrlFlag,
  lastSetUp,
  Port,
} from "@devbox/machine/config.ts";
import { logReadOf } from "@devbox/machine/fields.ts";
import { checkoutOf, headOf, Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { header, listen, readBody } from "@devbox/machine/listen.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { BARE_METAL, origin, snapshotFlags } from "@devbox/machine/machines.ts";
import { Output } from "@devbox/machine/output.ts";
import { Pairing, pairingUrl } from "@devbox/machine/pair.ts";
import { rexHere } from "@devbox/machine/rex-client.ts";
import {
  ALREADY_RUNNING,
  fingerprint,
  handOut,
  KEY_HEADER,
  newNonce,
  NOT_RECORDED,
  PAIR_MS,
  PublicKey,
  SIGNATURE_HEADER,
  verifyRequest,
} from "@devbox/machine/signed.ts";
import type { Challenges, Do, Fields } from "@devbox/machine/signed.ts";
import { userManagerEnv } from "@devbox/machine/systemd.ts";
import {
  isTunnelToken,
  isTunnelUrl,
  tunnelTokenFile,
  withTunnel,
} from "@devbox/machine/tunnel.ts";
import { SPOKE_PORT } from "@devbox/machine/vitals.ts";
import type {
  AppStatus,
  Chosen,
  Devbox,
  Installed,
  Installing,
  Rex,
  Run,
  RunWhat,
  SelfKind,
  UnitStatus,
  Vitals,
} from "@devbox/machine/vitals.ts";
import type { Down, Up } from "@devbox/machine/wire.ts";
import { Effect, Exit, FileSystem, Option, Result, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import { choicesOf, withChoices } from "./apply.ts";
import { appsOf, probeApps } from "./apps.ts";
import { readBoard } from "./board.ts";
import { chosenHere, installedHere, settingUpHere } from "./chosen.ts";
import { dial, hubJoinFile, writeSecret } from "./dial.ts";
import { installingOf, installOf, scriptOf, sshArgv } from "./install.ts";
import type { Install } from "./install.ts";
import { forgetHub } from "./leave.ts";
import { readLog } from "./log.ts";
import type { LogChunk } from "./log.ts";
import { reportHere } from "./report.ts";
import { anyRunning, beginRun, dataOf, runsDir, runsHere } from "./runs.ts";
import type { RunFiles } from "./runs.ts";
import { unitsHere } from "./units.ts";

/** What this machine is, from what it can see of itself. */
export const kindHere = Effect.gen(function* () {
  const host = yield* Host;

  if (host.platform === "darwin") {
    return "mac" satisfies SelfKind;
  }

  const ran = yield* host.run(["systemd-detect-virt"], { timeoutMs: 3000 });
  const virt = ran.code === 0 ? ran.stdout.trim() || BARE_METAL : BARE_METAL;

  if (virt === "wsl") {
    return "wsl" satisfies SelfKind;
  }

  return (virt === BARE_METAL ? "computer" : "vm") satisfies SelfKind;
});

/** The devbox this spoke runs, with the commit of the checkout it runs from, if git can say. */
export const devboxHere = (version: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const commit = yield* Option.match(checkoutOf(host.self), {
      onNone: () => Effect.succeed(null),
      onSome: (checkout) => Effect.map(headOf(checkout), Result.getOrNull),
    });

    return { version, commit } satisfies Devbox;
  });

type ReplyBody =
  | { readonly error: string }
  | { readonly asked: true }
  | { readonly asked: true; readonly run: string }
  | { readonly left: true }
  | LogChunk
  | BoardRead
  | { readonly url: string }
  | { readonly nonce: string }
  | {
      readonly kind: SelfKind;
      readonly vitals: Vitals;
      readonly trusts: readonly string[];
      readonly rex: Rex | null;
      readonly apps: readonly AppStatus[];
      readonly chosen: Chosen;
      readonly installed: Installed;
      readonly runs: readonly Run[];
      readonly settingUp: boolean;
      readonly units: readonly UnitStatus[];
      readonly devbox: Devbox;
    };

interface Reply {
  readonly status: number;
  readonly body: ReplyBody;
}

const reply = (status: number, body: ReplyBody) =>
  ({ status, body }) satisfies Reply;

const refuse = (status: number, error: string) => reply(status, { error });

export const MAX_BODY_BYTES = 4096;

interface Asked {
  readonly fields: Fields;
  readonly key: string;
  readonly via: "http" | "socket";
}

type Action = (
  asked: Asked
) => Effect.Effect<Reply, never, FileSystem.FileSystem | Host>;

const saveToken = (home: string, token: string) =>
  writeSecret(tunnelTokenFile(home), token).pipe(Effect.option);

const removeToken = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.remove(tunnelTokenFile(home), { force: true });
  }).pipe(Effect.option);

const Paired = Schema.fromJsonString(Pairing);

const singleFlight = <A>(whileRunning: A) => {
  let running = false;

  return <E, R>(run: Effect.Effect<A, E, R>) =>
    Effect.suspend(() => {
      if (running) {
        return Effect.succeed(whileRunning);
      }

      running = true;

      return run.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            running = false;
          })
        )
      );
    });
};

/** `devbox spoke`, which reports `version` as the devbox it runs. */
export const spoke = (version: string) =>
  Command.make(
    "spoke",
    {
      host: Flag.String("host").pipe(
        Flag.withDescription(
          "address to listen on, for example a Tailscale IP"
        ),
        Flag.withSchema(BindHost),
        Flag.withDefault("127.0.0.1")
      ),
      port: Flag.Int("port").pipe(
        Flag.withDescription(`port to listen on (default ${SPOKE_PORT})`),
        Flag.withSchema(Port),
        Flag.withDefault(SPOKE_PORT)
      ),
      trust: Flag.String("trust").pipe(
        Flag.withDescription(
          "a hub key, printed by `devbox hub key`, to take signed requests from (repeatable)"
        ),
        Flag.withSchema(PublicKey),
        Flag.atLeast(0)
      ),
      hubUrl: hubUrlFlag(
        "the hub to report to, over one socket, with the join token `devbox up --join` saved"
      ),
      t3: snapshotFlags.t3,
      t3Port: snapshotFlags.t3Port,
    },
    ({ host, port, trust, hubUrl, t3, t3Port }) =>
      Effect.gen(function* () {
        const out = yield* Output;
        const computer = yield* Host;
        const { home } = yield* Locations;
        const kind = yield* kindHere;
        const devbox = yield* devboxHere(version);
        let trusted = trust;
        const trusts = () => trusted.map(fingerprint);

        const http = yield* Http;

        const context = yield* Effect.context<
          Host | FileSystem.FileSystem | Output
        >();

        let challenges: Challenges = new Map();
        const busy = refuse(409, ALREADY_RUNNING);
        const oneRunAtATime = singleFlight(busy);

        const begin = (
          data: string,
          what: RunWhat,
          install: Installing | undefined,
          spawn: (
            run: RunFiles
          ) => Effect.Effect<boolean, never, FileSystem.FileSystem | Host>
        ) =>
          Effect.gen(function* () {
            if (yield* anyRunning(runsDir(data))) {
              return Result.fail<Reply>(busy);
            }

            const run = yield* beginRun(data, what, install).pipe(
              Effect.option
            );

            if (Option.isNone(run)) {
              return Result.fail<Reply>(
                refuse(500, "this spoke could not record the run")
              );
            }

            return (yield* spawn(run.value))
              ? Result.succeed<RunFiles>(run.value)
              : Result.fail<Reply>(
                  refuse(500, "this spoke could not start the run")
                );
          });

        const start = (
          what: RunWhat,
          said: string,
          args: (up: readonly string[]) => readonly string[],
          prepare: Effect.Effect<
            Option.Option<Reply>,
            never,
            FileSystem.FileSystem
          >
        ) =>
          Effect.gen(function* () {
            const setUp = yield* lastSetUp(home);

            if (Option.isNone(setUp)) {
              return refuse(409, NOT_RECORDED);
            }

            const { data, up } = setUp.value;

            if (yield* anyRunning(runsDir(data))) {
              return busy;
            }

            const failed = yield* prepare;

            if (Option.isSome(failed)) {
              return failed.value;
            }

            const env = yield* userManagerEnv;

            const begun = yield* begin(data, what, undefined, (run) =>
              Effect.as(
                computer.spawnDetached([...computer.self, ...args(up)], {
                  env,
                  log: run.log,
                  exit: run.exit,
                }),
                true
              )
            );

            if (Result.isFailure(begun)) {
              return begun.failure;
            }

            yield* out.log(`spoke: ${said}`);

            return reply(202, { asked: true, run: begun.success.id });
          });

        const nothingFirst = Effect.succeed(Option.none<Reply>());

        const update = () =>
          oneRunAtATime(
            start(
              "update",
              "the hub asked for an update, running devbox update",
              () => ["update"],
              nothingFirst
            )
          );

        const tunnel = ({ fields: { token, url } }: Asked) => {
          if (token === undefined || !isTunnelToken(token)) {
            return Effect.succeed(
              refuse(400, "a tunnel request needs a tunnel token")
            );
          }

          if (url === undefined || !isTunnelUrl(url)) {
            return Effect.succeed(
              refuse(
                400,
                "a tunnel request needs an https origin with nothing after the host name"
              )
            );
          }

          return oneRunAtATime(
            start(
              "tunnel",
              `the hub asked to publish this machine at ${url}, running devbox up again`,
              (up) => ["up", ...withTunnel(up, Option.some(url))],
              Effect.map(saveToken(home, token), (saved) =>
                Option.isSome(saved)
                  ? Option.none()
                  : Option.some(
                      refuse(500, "this spoke could not save the tunnel token")
                    )
              )
            )
          );
        };

        const untunnel = () =>
          oneRunAtATime(
            start(
              "untunnel",
              "the hub asked to take this machine off the internet, running devbox up again",
              (up) => ["up", ...withTunnel(up, Option.none())],
              Effect.map(removeToken(home), (removed) =>
                Option.isSome(removed)
                  ? Option.none()
                  : Option.some(
                      refuse(
                        500,
                        "this spoke could not delete the tunnel token"
                      )
                    )
              )
            )
          );

        const apply = ({ fields }: Asked) =>
          Result.match(choicesOf(fields), {
            onFailure: (why) => Effect.succeed(refuse(400, why)),
            onSuccess: (choices) =>
              oneRunAtATime(
                start(
                  "apply",
                  "the hub asked to change what this machine has, running devbox up again",
                  (up) => ["up", ...withChoices(up, choices)],
                  nothingFirst
                )
              ),
          });

        const pair = () =>
          Effect.gen(function* () {
            const ran = yield* computer.run(
              [...computer.self, "pair", "--json", "--label", "hub"],
              {
                timeoutMs: PAIR_MS,
              }
            );

            const pairing = Schema.decodeUnknownOption(Paired)(
              ran.stdout.trim()
            );

            if (ran.code !== 0 || Option.isNone(pairing)) {
              return refuse(502, "devbox pair gave no pairing link");
            }

            yield* out.log("spoke: the hub asked for a pairing link");

            return reply(200, { url: pairingUrl(pairing.value) });
          });

        const installing = (install: Install, script: string) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            const data = yield* dataOf(home);
            const env = yield* userManagerEnv;

            const begun = yield* begin(
              data,
              "install",
              installingOf(install),
              (run) => {
                const input = `${run.log}.in`;

                return writeSecret(input, script).pipe(
                  Effect.andThen(
                    computer.spawnDetached(sshArgv(install), {
                      env,
                      log: run.log,
                      exit: run.exit,
                      stdin: input,
                    })
                  ),
                  Effect.as(true),
                  Effect.orElseSucceed(() => false),
                  Effect.ensuring(
                    fs.remove(input, { force: true }).pipe(Effect.ignore)
                  )
                );
              }
            );

            if (Result.isFailure(begun)) {
              return begun.failure;
            }

            yield* out.log(
              `spoke: the hub asked to install devbox on ${install.user}@${install.host} as ${install.name}, running ssh`
            );

            return reply(202, { asked: true, run: begun.success.id });
          });

        const install = ({ fields, key }: Asked) =>
          Result.match(
            Result.flatMap(installOf(fields), (asked) =>
              Result.map(
                scriptOf(asked, { trust: key, hubUrl }),
                (script) => [asked, script] as const
              )
            ),
            {
              onFailure: (why) => Effect.succeed(refuse(400, why)),
              onSuccess: ([asked, script]) =>
                oneRunAtATime(installing(asked, script)),
            }
          );

        const log = ({ fields }: Asked) =>
          Result.match(logReadOf(fields), {
            onFailure: (why) => Effect.succeed(refuse(400, why)),
            onSuccess: (read) =>
              Effect.gen(function* () {
                const chunk = yield* readLog(yield* dataOf(home), read);

                return Option.match(chunk, {
                  onNone: () =>
                    refuse(404, "this spoke recorded no run with that id"),
                  onSome: (found) => reply(200, found),
                });
              }),
          });

        const board = () =>
          Effect.map(
            Effect.provideService(readBoard(home), Http, http),
            (read) => reply(200, read)
          );

        const leave = ({ key, via }: Asked) =>
          oneRunAtATime(
            Effect.gen(function* () {
              const setUp = yield* lastSetUp(home);

              if (
                Option.isSome(setUp) &&
                (yield* anyRunning(runsDir(setUp.value.data)))
              ) {
                return busy;
              }

              const leaving = {
                key,
                hubUrl: via === "socket" ? hubUrl : Option.none<string>(),
              };

              const forgot = yield* forgetHub(
                home,
                Option.match(setUp, {
                  onNone: () => [],
                  onSome: ({ up }) => up,
                }),
                leaving
              ).pipe(Effect.option);

              if (Option.isNone(forgot)) {
                return refuse(500, "this spoke could not forget the hub");
              }

              trusted = trusted.filter((k) => k !== key);
              yield* out.log("spoke: a hub asked this machine to leave it");

              if (Option.isNone(setUp) || Option.isNone(forgot.value)) {
                return reply(200, { left: true });
              }

              const up = forgot.value.value;
              const env = yield* userManagerEnv;

              const begun = yield* begin(
                setUp.value.data,
                "leave",
                undefined,
                (run) =>
                  Effect.as(
                    computer.spawnDetached([...computer.self, "up", ...up], {
                      env,
                      log: run.log,
                      exit: run.exit,
                    }),
                    true
                  )
              );

              return Result.isFailure(begun)
                ? begun.failure
                : reply(202, { asked: true, run: begun.success.id });
            })
          );

        const actions: ReadonlyMap<string, Action> = new Map<Do, Action>([
          ["update", update],
          ["pair", pair],
          ["tunnel", tunnel],
          ["untunnel", untunnel],
          ["apply", apply],
          ["install", install],
          ["log", log],
          ["board", board],
          ["leave", leave],
        ]);

        const challenge = Effect.sync(() => {
          const nonce = newNonce();
          challenges = handOut(challenges, nonce, Date.now());

          return nonce;
        });

        const take = (
          signed: {
            readonly body: string;
            readonly key: string | undefined;
            readonly signature: string | undefined;
          },
          via: Asked["via"]
        ) =>
          Effect.gen(function* () {
            if (Buffer.byteLength(signed.body) > MAX_BODY_BYTES) {
              return refuse(413, "a signed request is not that long");
            }

            const verdict = verifyRequest(
              signed,
              trusted,
              Date.now(),
              challenges
            );

            if (!verdict.ok) {
              return refuse(403, verdict.why);
            }

            ({ challenges } = verdict);
            const action = actions.get(verdict.do);

            if (action === undefined) {
              return refuse(400, "this spoke does not do that");
            }

            return yield* action({
              fields: verdict.fields,
              key: verdict.key,
              via,
            });
          });

        const answer = (req: http.IncomingMessage) =>
          Effect.gen(function* () {
            const { pathname } = new URL(req.url ?? "/", "http://spoke");

            if (pathname === "/api/spoke") {
              if (req.method !== "GET") {
                return refuse(405, "use GET");
              }

              const [
                vitals,
                rex,
                probed,
                chosen,
                installed,
                runs,
                settingUp,
                units,
              ] = yield* Effect.all(
                [
                  computer.vitals(home),
                  Effect.provideService(rexHere(home), Http, http),
                  probeApps(home),
                  chosenHere(home),
                  installedHere(home),
                  runsHere(home),
                  settingUpHere(home),
                  unitsHere,
                ],
                { concurrency: 8 }
              );

              const apps = appsOf(probed, rex);

              return reply(200, {
                trusts: trusts(),
                kind,
                vitals,
                rex,
                apps,
                chosen,
                installed,
                runs,
                settingUp,
                units,
                devbox,
              });
            }

            if (pathname === "/api/challenge") {
              if (req.method !== "GET") {
                return refuse(405, "use GET");
              }

              return reply(200, { nonce: yield* challenge });
            }

            if (pathname !== "/api/do") {
              return refuse(404, "not found");
            }

            if (req.method !== "POST") {
              return refuse(405, "use POST");
            }

            const body = yield* Effect.promise(
              async () => await readBody(req, MAX_BODY_BYTES)
            );

            if (body === null) {
              return refuse(413, "a signed request is not that long");
            }

            return yield* take(
              {
                body,
                key: header(req, KEY_HEADER),
                signature: header(req, SIGNATURE_HEADER),
              },
              "http"
            );
          });

        const answerDown = (down: Down) =>
          down.ask === "challenge"
            ? Effect.map(
                challenge,
                (nonce) => ({ nonce, id: down.id }) satisfies Up
              )
            : Effect.map(
                take(down, "socket"),
                ({ status, body }) =>
                  ({
                    status,
                    id: down.id,
                    body: JSON.stringify(body),
                  }) satisfies Up
              );

        const respond = (
          res: http.ServerResponse,
          answered: Exit.Exit<Reply>
        ) => {
          if (Exit.isFailure(answered)) {
            res.writeHead(500);
            res.end();

            return;
          }

          const { status, body } = answered.value;

          const headers: http.OutgoingHttpHeaders = {
            "cache-control": "no-store",
            "content-type": "application/json; charset=utf-8",
          };

          if (status === 413) {
            headers.connection = "close";
          }

          res.writeHead(status, headers);
          res.end(`${JSON.stringify(body)}\n`);
        };

        yield* listen(host, port, (req, res) => {
          Effect.runCallbackWith(context)(answer(req), {
            onExit: (answered) => {
              respond(res, answered);
            },
          });
        });
        yield* out.log(
          `spoke: ${origin(host, port)}/api/spoke, taking requests from ${trust.length} hub key${trust.length === 1 ? "" : "s"}`
        );

        if (Option.isSome(hubUrl)) {
          yield* Effect.forkScoped(
            dial({
              joinFile: hubJoinFile(home),
              who: "spoke",
              rejoin: `make a new code on the hub's page and run devbox up --hub-url ${hubUrl.value} --join <code>`,
              hub: hubUrl.value,
              report: (hubMs) =>
                reportHere(
                  { kind, devbox, trusts, home, t3Port, t3, t3Host: host },
                  hubMs
                ),
              answer: answerDown,
            })
          );
        }

        return yield* Effect.never;
      }).pipe(Effect.scoped)
  ).pipe(
    Command.withDescription(
      "Answer the hub with this machine's load, memory and disk, and update, pair or publish T3 Code, change its agents, apps, tools and skills, install devbox on another machine over ssh, or stop trusting the hub, when a trusted hub asks"
    )
  );
