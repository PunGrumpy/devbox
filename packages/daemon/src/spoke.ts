import type http from "node:http";

import { backupHere } from "@devbox/machine/backup.ts";
import { BindHost, hubUrlFlag, portFlag } from "@devbox/machine/config.ts";
import { dotfilesHere } from "@devbox/machine/dotfiles-here.ts";
import { checkoutOf, headOf, Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { header, listen, readBody } from "@devbox/machine/listen.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { origin, snapshotFlags } from "@devbox/machine/machines.ts";
import { Output } from "@devbox/machine/output.ts";
import { rexHere } from "@devbox/machine/rex-client.ts";
import {
  fingerprint,
  handOut,
  hasUnknownField,
  KEY_HEADER,
  moment,
  newChallenges,
  PublicKey,
  SIGNATURE_HEADER,
  verifyRequest,
} from "@devbox/machine/signed.ts";
import type { Challenges } from "@devbox/machine/signed.ts";
import { BARE_METAL } from "@devbox/machine/snapshot.ts";
import { osHere } from "@devbox/machine/system.ts";
import { SPOKE_PORT } from "@devbox/machine/vitals.ts";
import type { Devbox, SelfKind } from "@devbox/machine/vitals.ts";
import type { Down, Up } from "@devbox/machine/wire.ts";
import { Effect, Exit, Option, Result } from "effect";
import type { FileSystem } from "effect";
import { Command, Flag } from "effect/cli";

import { actionsHere, NOT_DONE, refuse, reply } from "./actions.ts";
import type { Action, Asked, Reply } from "./actions.ts";
import { REPORT_GAP_MS } from "./agent-socket.ts";
import type { Pushed } from "./agent-socket.ts";
import { otherAgentsHere } from "./agents/here.ts";
import { appsOf, probeApps } from "./apps.ts";
import { backupSetupHere } from "./backup-here.ts";
import { chosenHere, installedHere, settingUpHere } from "./chosen.ts";
import { storageWatch } from "./clean.ts";
import type { CleanReader } from "./clean.ts";
import { dial, hubJoinFile } from "./dial.ts";
import { doctorHere } from "./doctor.ts";
import { stillTrusted } from "./leave.ts";
import { reportHere } from "./report.ts";
import { runsHere } from "./runs.ts";
import { signInsHere } from "./sign-in.ts";
import type { SkillsReader } from "./skills.ts";
import { t3Said } from "./t3-reader.ts";
import type { T3Reader } from "./t3-reader.ts";
import { unitsHere } from "./units.ts";
import { usersHere } from "./users.ts";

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

export const MAX_BODY_BYTES = 4096;

const respond = (res: http.ServerResponse, answered: Exit.Exit<Reply>) => {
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

/** What reads the files that only the command line knows how to read. */
export interface Readers {
  readonly cleanReader: CleanReader;
  readonly skillsReader: SkillsReader;
  readonly t3Reader: T3Reader;
}

/** `devbox spoke`, which reports `version` as the devbox it runs. */
export const spoke = (
  version: string,
  { cleanReader, skillsReader, t3Reader }: Readers
) =>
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
      port: portFlag("port", `port to listen on (default ${SPOKE_PORT})`).pipe(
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
        const doctor = yield* doctorHere;
        let trusted = yield* stillTrusted(home, trust);
        const trusts = () => trusted.map(fingerprint);

        const http = yield* Http;

        const context = yield* Effect.context<
          Host | FileSystem.FileSystem | Output
        >();

        let challenges: Challenges = newChallenges();

        const signIns = yield* signInsHere({ home, t3Reader, who: "spoke" });
        const lastSigned = new Map<Asked["via"], string>();

        const t3For = (via: Asked["via"]) =>
          signIns.t3ReaderFor(() =>
            trusted.length === 1
              ? trusted[0]
              : trusted.find((key) => key === lastSigned.get(via))
          );

        const actions: ReadonlyMap<string, Action> = new Map([
          ...(yield* actionsHere({
            cleanReader,
            skillsReader,
            home,
            who: "spoke",
            untrust: (key) => {
              trusted = trusted.filter((k) => k !== key);
            },
          })),
          ["sign-in", signIns.signIn],
        ]);

        const challenge = Effect.map(moment, ({ steady }) =>
          handOut(challenges, steady)
        );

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
              yield* moment,
              challenges
            );

            if (!verdict.ok) {
              return refuse(403, verdict.why);
            }

            ({ challenges } = verdict);
            lastSigned.set(via, verdict.key);
            const action = actions.get(verdict.do);

            if (action === undefined) {
              return refuse(400, NOT_DONE);
            }

            return yield* action({
              fields: verdict.fields,
              hasMore: hasUnknownField(signed.body),
              key: verdict.key,
              via,
              hubUrl,
            });
          });

        const answer = (req: http.IncomingMessage) =>
          Effect.gen(function* () {
            const { pathname } = new URL(req.url ?? "/", "http://spoke");

            if (pathname === "/api/spoke") {
              if (req.method !== "GET") {
                return refuse(405, "use GET");
              }

              const askRex = yield* Effect.cached(
                Effect.provideService(rexHere(home), Http, http)
              );

              const [
                vitals,
                rexSeen,
                probed,
                chosen,
                installed,
                runs,
                settingUp,
                units,
                backup,
                t3Seen,
                os,
                users,
                backupSetup,
                dotfiles,
                otherAgents,
                cleaning,
                skills,
              ] = yield* Effect.all(
                [
                  computer.vitals(home),
                  askRex,
                  probeApps(home),
                  chosenHere(home),
                  installedHere(home),
                  runsHere(home),
                  settingUpHere(home),
                  unitsHere,
                  backupHere(home),
                  t3Said(t3For("http"), home),
                  osHere,
                  usersHere(home),
                  backupSetupHere(home),
                  dotfilesHere(home),
                  Effect.provideService(
                    otherAgentsHere({ home, t3Reader, rex: askRex }),
                    Http,
                    http
                  ),
                  cleanReader.now(home),
                  skillsReader.now(home),
                ],
                { concurrency: 11 }
              );

              const rex = rexSeen?.rex ?? null;
              const apps = appsOf(probed, rex);

              return reply(200, {
                ...t3Seen,
                trusts: trusts(),
                os: os ?? undefined,
                doctor: Option.getOrUndefined(doctor()),
                users: users ?? undefined,
                kind,
                vitals,
                rex,
                apps,
                chosen,
                installed,
                runs,
                settingUp,
                units,
                backup,
                backupSetup,
                dotfiles,
                devbox,
                otherAgents,
                skills,
                storage: Option.getOrUndefined(
                  Option.map(cleaning, ({ storage }) => storage)
                ),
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

        yield* listen(host, port, (req, res) => {
          Effect.runCallbackWith(context)(answer(req), {
            onExit: (answered) => {
              respond(res, answered);
            },
          });
        });
        yield* out.log(
          `spoke: ${origin(host, port)}/api/spoke, taking requests from ${trusted.length} hub key${trusted.length === 1 ? "" : "s"}`
        );

        if (Option.isSome(hubUrl)) {
          const { changed, told } = yield* storageWatch(
            cleanReader,
            home,
            REPORT_GAP_MS
          );

          yield* told;

          const storageNews = changed.pipe(
            Effect.andThen(told),
            Effect.as({ kind: "report" } satisfies Pushed),
            Effect.provide(
              yield* Effect.context<FileSystem.FileSystem | Host>()
            )
          );

          yield* Effect.forkScoped(
            dial({
              joinFile: hubJoinFile(home),
              who: "spoke",
              rejoin: `make a new code on the hub's page and run devbox up --hub-url ${hubUrl.value} --join <code>`,
              hub: hubUrl.value,
              report: (hubMs) =>
                reportHere(
                  {
                    kind,
                    cleanReader,
                    skillsReader,
                    devbox,
                    doctor,
                    trusts,
                    home,
                    t3Port,
                    t3,
                    t3Reader: t3For("socket"),
                    t3Host: host,
                  },
                  hubMs
                ),
              answer: answerDown,
              pushed: [storageNews],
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
