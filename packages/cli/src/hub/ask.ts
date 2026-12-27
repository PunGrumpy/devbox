import { Http } from "@devbox/machine/http.ts";
import type { Answer } from "@devbox/machine/http.ts";
import { origin, spokeAddresses } from "@devbox/machine/machines.ts";
import { Nonce, signRequest } from "@devbox/machine/signed.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import type { Machine } from "@devbox/machine/snapshot.ts";
import { Clock, Effect, Option, Schema } from "effect";
import type { Semaphore } from "effect";

import { lost, SPOKE_ACTIONS, spokeReply } from "./act.ts";
import type { Action, SpokeAction } from "./act.ts";
import { answerCloudflare } from "./cloudflare-ask.ts";
import type { CloudflareAsk } from "./cloudflare-ask.ts";
import { refuse } from "./login.ts";
import type { Reply } from "./login.ts";
import type { HubSecrets } from "./secrets.ts";
import { searchSkills } from "./skills.ts";
import type { SkillsAsk } from "./skills.ts";
import type { HubStore } from "./store.ts";
import { publish, tookOf, TUNNEL_MS, unpublish } from "./tunnel.ts";
import type { TunnelJob } from "./tunnel.ts";

/** What a request for a machine needs besides the machine. */
export interface AskContext {
  readonly secrets: HubSecrets;
  readonly spokePort: number;
  readonly t3Port: number;
  /** Held by a publish or an unpublish, so two never interleave, whatever machine they are for. */
  readonly tunnels: Semaphore.Semaphore;
  /** Every machine the hub knows, by name. */
  readonly names: readonly string[];
}

type Run = (
  machine: Machine,
  context: AskContext,
  fields: Fields
) => Effect.Effect<Reply, never, Http | HubStore>;

const spokeAnswers = (action: SpokeAction) =>
  ((machine, { secrets, spokePort }, fields) =>
    Effect.map(
      tellSpoke(
        machine,
        action,
        fields,
        secrets,
        spokePort,
        SPOKE_ACTIONS[action].timeoutMs
      ),
      ({ sent, answered }) =>
        sent && Option.isNone(answered)
          ? refuse(502, lost(action, `${machine.name} did not answer`))
          : spokeReply(action, machine.name, answered)
    )) satisfies Run;

const tunnelJob = (machine: Machine, context: AskContext) =>
  ({
    name: machine.name,
    service:
      machine.tailscale === null
        ? null
        : origin(machine.tailscale.ip, context.t3Port),
    others: context.names.filter((name) => name !== machine.name),
    tell: (action, fields) =>
      Effect.map(
        tellSpoke(
          machine,
          action,
          fields,
          context.secrets,
          context.spokePort,
          TUNNEL_MS
        ),
        ({ sent, answered }) => (sent ? tookOf(answered) : "no")
      ),
  }) satisfies TunnelJob;

const ACTIONS: Readonly<Record<Action, Run>> = {
  update: spokeAnswers("update"),
  pair: spokeAnswers("pair"),
  apply: spokeAnswers("apply"),
  install: spokeAnswers("install"),
  log: spokeAnswers("log"),
  board: spokeAnswers("board"),
  leave: spokeAnswers("leave"),
  "restart-unit": spokeAnswers("restart-unit"),
  reboot: spokeAnswers("reboot"),
  updates: spokeAnswers("updates"),
  journal: spokeAnswers("journal"),
  project: spokeAnswers("project"),
  "remove-project": spokeAnswers("remove-project"),
  deploy: spokeAnswers("deploy"),
  "project-log": spokeAnswers("project-log"),
  "project-secret": spokeAnswers("project-secret"),
  "backup-project": spokeAnswers("backup-project"),
  database: spokeAnswers("database"),
  "backup-database": spokeAnswers("backup-database"),
  "remove-database": spokeAnswers("remove-database"),
  tunnel: (machine, context) =>
    context.tunnels.withPermits(1)(publish(tunnelJob(machine, context))),
  untunnel: (machine, context) =>
    context.tunnels.withPermits(1)(unpublish(tunnelJob(machine, context))),
};

/**
 * A request the hub has admitted: one that only a machine's spoke can answer, one about the hub's
 * Cloudflare login or what it made there, or a search of skills.sh.
 */
export type Ask =
  | {
      readonly ask: Action;
      readonly machine: Machine;
      readonly fields: Fields;
    }
  | CloudflareAsk
  | SkillsAsk;

/** Runs what an admitted request asks for. */
export const answer = (asked: Ask, context: AskContext) => {
  if ("machine" in asked) {
    return ACTIONS[asked.ask](asked.machine, context, asked.fields);
  }

  return asked.ask === "skills"
    ? searchSkills(asked.q)
    : answerCloudflare(asked, context.tunnels);
};

const Challenge = Schema.fromJsonString(Schema.Struct({ nonce: Nonce }));

interface Told {
  readonly sent: boolean;
  readonly answered: Option.Option<Answer>;
}

const tellSpoke = (
  machine: Machine,
  action: Do,
  fields: Fields,
  secrets: HubSecrets,
  spokePort: number,
  timeoutMs: number
) =>
  Effect.gen(function* () {
    const http = yield* Http;

    for (const address of spokeAddresses(machine)) {
      const spoke = origin(address, spokePort);

      const challenge = Option.flatMap(
        yield* http.fetchText(`${spoke}/api/challenge`, 2000),
        ({ body }) => Schema.decodeUnknownOption(Challenge)(body)
      );

      if (Option.isNone(challenge)) {
        continue;
      }

      const signed = signRequest(
        secrets.privateKey,
        new Date(yield* Clock.currentTimeMillis),
        challenge.value.nonce,
        action,
        fields
      );

      const answered = yield* http.post(
        `${spoke}/api/do`,
        {
          body: signed.body,
          contentType: "application/json",
          headers: signed.headers,
        },
        timeoutMs
      );

      return { sent: true, answered } satisfies Told;
    }

    return { sent: false, answered: Option.none() } satisfies Told;
  });
