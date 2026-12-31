import { Http } from "@devbox/machine/http.ts";
import type { Answer } from "@devbox/machine/http.ts";
import { origin, spokeAddresses } from "@devbox/machine/machines.ts";
import { Nonce, signRequest } from "@devbox/machine/signed.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import type { Machine } from "@devbox/machine/snapshot.ts";
import { Clock, Effect, Option, Schema } from "effect";
import type { Semaphore } from "effect";
import { constTrue } from "effect/Function";

import { answerAccess, isAccessAsk } from "./access-ask.ts";
import type { AccessAsk } from "./access-ask.ts";
import { lost, SPOKE_ACTIONS, spokeReply } from "./act.ts";
import type { Action, SpokeAction } from "./act.ts";
import {
  answerAgentTokens,
  changeToAgentTokens,
  isAgentTokenChange,
} from "./agent-tokens.ts";
import type { AgentTokens, AgentTokensAsk } from "./agent-tokens.ts";
import { answerCloudflare } from "./cloudflare-ask.ts";
import type { CloudflareAsk } from "./cloudflare-ask.ts";
import { answerDotfiles } from "./dotfiles-answer.ts";
import { isDotfilesAsk } from "./dotfiles-ask.ts";
import type { DotfilesAsk } from "./dotfiles-ask.ts";
import type { Dotfiles } from "./dotfiles-store.ts";
import type { Kv } from "./enroll.ts";
import type { GitHubSignIn } from "./github.ts";
import { answerInvites, isInvitesAsk } from "./invite-ask.ts";
import type { InvitesAsk } from "./invite-ask.ts";
import { refuse } from "./login.ts";
import type { Reply } from "./login.ts";
import {
  answerNoticePlaces,
  changeToNoticePlaces,
  isNoticePlaceChange,
} from "./notice-place-ask.ts";
import type { NoticePlacesAsk } from "./notice-place-ask.ts";
import type { NoticePlaces } from "./notice-places.ts";
import { answerPeople, changeToPeople, isPeopleChange } from "./people.ts";
import type { People, PeopleAsk } from "./people.ts";
import {
  askedOf,
  askedOfHub,
  loginOf,
  changeAtCloudflare,
  recorded,
  recordReply,
} from "./record.ts";
import type { Asker, HubDatabase, RecordAsk, RecordBook } from "./record.ts";
import { readRepo } from "./repo.ts";
import type { RepoAsk } from "./repo.ts";
import type { HubSecrets } from "./secrets.ts";
import type { Giver } from "./setup-give.ts";
import { answerSetups } from "./setups-answer.ts";
import { isSetupsAsk } from "./setups-ask.ts";
import type { SetupsAsk } from "./setups-ask.ts";
import { dropSkills, withListAfter } from "./skill-lists.ts";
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
  /** Every machine the hub knows. */
  readonly machines: readonly Machine[];
  readonly atomically: HubDatabase["atomically"];
  readonly give: Giver<Http>;
  readonly record: RecordBook;
  readonly people: People;
  readonly agentTokens: AgentTokens;
  readonly noticePlaces: NoticePlaces;
  readonly dotfiles: Dotfiles;
  /** Where the hub keeps the skills of each machine. */
  readonly skillLists: Kv;
  /** Asks a machine for its list of skills at once, whatever is kept of it. It never fails. */
  readonly listSkills: (machine: Machine) => Effect.Effect<void, never, Http>;
  readonly github: Option.Option<GitHubSignIn>;
  /** Who the request is from. None for one that needs no sign-in. */
  readonly by: Option.Option<Asker>;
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
          ? refuse(502, lost(action, `${machine.name} did not answer`, fields))
          : spokeReply(action, machine.name, answered)
    )) satisfies Run;

const tunnelJob = (machine: Machine, context: AskContext) =>
  ({
    name: machine.name,
    service:
      machine.tailscale === null
        ? null
        : origin(machine.tailscale.ip, context.t3Port),
    others: context.machines.flatMap(({ name }) =>
      name === machine.name ? [] : [name]
    ),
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
  leave: (machine, context, fields) =>
    Effect.tap(spokeAnswers("leave")(machine, context, fields), (reply) =>
      reply.status === 200
        ? Effect.ignore(
            Effect.try(() => {
              dropSkills(context.skillLists, machine.name);
            })
          )
        : Effect.void
    ),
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
  "backup-memory": spokeAnswers("backup-memory"),
  copy: spokeAnswers("copy"),
  "sign-in": spokeAnswers("sign-in"),
  clean: spokeAnswers("clean"),
  link: (machine, context, fields) =>
    withListAfter(
      spokeAnswers("link")(machine, context, fields),
      context.listSkills(machine)
    ),
  aside: (machine, context, fields) =>
    withListAfter(
      spokeAnswers("aside")(machine, context, fields),
      context.listSkills(machine)
    ),
  "remove-database": spokeAnswers("remove-database"),
  connections: spokeAnswers("connections"),
  tunnel: (machine, context) =>
    context.tunnels.withPermits(1)(publish(tunnelJob(machine, context))),
  untunnel: (machine, context) =>
    context.tunnels.withPermits(1)(unpublish(tunnelJob(machine, context))),
};

/** A request the hub has admitted. */
export type Ask =
  | {
      readonly ask: Action;
      readonly machine: Machine;
      readonly fields: Fields;
    }
  | CloudflareAsk
  | PeopleAsk
  | InvitesAsk
  | AccessAsk
  | AgentTokensAsk
  | NoticePlacesAsk
  | DotfilesAsk
  | SetupsAsk
  | SkillsAsk
  | RepoAsk
  | RecordAsk;

type Doing = Exclude<
  Ask,
  | InvitesAsk
  | AccessAsk
  | DotfilesAsk
  | SetupsAsk
  | SkillsAsk
  | RepoAsk
  | RecordAsk
  | { readonly ask: "people" | "agent-tokens" | "notice-places" }
>;

const askingOf = ({ by, noticePlaces: places }: AskContext) => ({
  places,
  by: loginOf(by),
  now: Date.now(),
});

const askedBy = (
  asked: Doing,
  { agentTokens, noticePlaces, people }: AskContext
) => {
  if ("machine" in asked) {
    return askedOf(asked.machine.name, asked.ask, asked.fields);
  }

  if (isAgentTokenChange(asked)) {
    return askedOfHub(changeToAgentTokens(asked, agentTokens));
  }

  if (isNoticePlaceChange(asked)) {
    return askedOfHub(changeToNoticePlaces(asked, noticePlaces));
  }

  return askedOfHub(
    isPeopleChange(asked)
      ? changeToPeople(asked, people)
      : changeAtCloudflare(asked)
  );
};

const doing = (asked: Doing, context: AskContext) => {
  if ("machine" in asked) {
    return ACTIONS[asked.ask](asked.machine, context, asked.fields);
  }

  if (isAgentTokenChange(asked)) {
    return Effect.sync(() =>
      answerAgentTokens(asked, context.agentTokens, loginOf(context.by))
    );
  }

  if (isNoticePlaceChange(asked)) {
    return answerNoticePlaces(asked, askingOf(context));
  }

  return isPeopleChange(asked)
    ? answerPeople(asked, { ...context, now: Date.now() })
    : answerCloudflare(asked, context.tunnels);
};

export const answer = (asked: Ask, context: AskContext) => {
  if (asked.ask === "skills") {
    return searchSkills(asked.q);
  }

  if (asked.ask === "repo") {
    return readRepo(asked, context.github);
  }

  if (asked.ask === "record") {
    return recordReply(context.record, asked.before, Date.now());
  }

  if (asked.ask === "people") {
    return answerPeople(asked, { ...context, now: Date.now() });
  }

  if (isInvitesAsk(asked)) {
    return answerInvites(asked, { ...context, now: Date.now });
  }

  if (isAccessAsk(asked)) {
    return answerAccess(asked, { ...context, now: Date.now });
  }

  if (isDotfilesAsk(asked)) {
    return answerDotfiles(asked, {
      ...context,
      key: context.secrets.key,
      machines: () => context.machines,
      now: Date.now,
    });
  }

  if (isSetupsAsk(asked)) {
    return answerSetups(asked, {
      ...context,
      machines: () => context.machines,
      now: Date.now,
    });
  }

  if (asked.ask === "agent-tokens") {
    return Effect.sync(() =>
      answerAgentTokens(asked, context.agentTokens, loginOf(context.by))
    );
  }

  if (asked.ask === "notice-places") {
    return answerNoticePlaces(asked, askingOf(context));
  }

  return recorded(
    context.record,
    { asked: askedBy(asked, context), by: context.by, now: Date.now },
    doing(asked, context)
  );
};

const Challenge = Schema.fromJsonString(Schema.Struct({ nonce: Nonce }));

/** What came of a signed request, or of none. */
export interface Told {
  readonly sent: boolean;
  readonly answered: Option.Option<Answer>;
}

/**
 * Asks the spoke of a machine to do the action: a nonce, then a request signed with it. `sent` says
 * whether that went out, so whether the spoke may have done it. `isStill` is asked right before it is
 * signed, and nothing goes out once that says no.
 */
export const tellSpoke = (
  machine: Machine,
  action: Do,
  fields: Fields,
  secrets: HubSecrets,
  spokePort: number,
  timeoutMs: number,
  isStill: () => boolean = constTrue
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

      if (!isStill()) {
        return { sent: false, answered: Option.none() } satisfies Told;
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
