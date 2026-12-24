import { okBody } from "@devbox/machine/http.ts";
import type { Answer, Http } from "@devbox/machine/http.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Effect, Option, Schema } from "effect";

import { NO_LOGIN, sameMachine } from "./act.ts";
import { bearerOf, loadCloudflare } from "./cloudflare-auth.ts";
import type { CloudflareAccount } from "./cloudflare-auth.ts";
import type { CloudflareRefused } from "./cloudflare-refused.ts";
import { cloudflareApi } from "./cloudflare.ts";
import type { DnsRecord, NewRule, Ruleset } from "./cloudflare.ts";
import { json, refuse } from "./login.ts";
import type { Reply } from "./login.ts";
import { HubStore } from "./store.ts";

/**
 * The machine name in lower case, with anything outside a-z and 0-9 turned into a dash, one for
 * each UTF-16 code unit.
 */
export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/gu, (outside) => "-".repeat(outside.length));

export const hostnameOf = (name: string, zone: string) =>
  `t3-${slugOf(name)}.${zone}`;

const DNS_LABEL_UP_TO_63 = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const ONE_DNS_LABEL = new RegExp(`^${DNS_LABEL_UP_TO_63}$`, "u");
const ZONE = new RegExp(`^(?:${DNS_LABEL_UP_TO_63}\\.)+[a-z0-9-]{2,63}$`, "u");

const hostable = (name: string, zone: string) =>
  ONE_DNS_LABEL.test(`t3-${slugOf(name)}`) && ZONE.test(zone);

/** The WAF expression docs/remote-access.md gives, which blocks T3's MCP paths on the hostname. */
export const expressionFor = (hostname: string) =>
  `(http.host eq "${hostname}" and (starts_with(lower(http.request.uri.path), "/mcp") or starts_with(lower(http.request.uri.path), "/oauth/mcp")))`;

/**
 * How devbox tells what it made from what the owner made: a rule by its `ref`, a tunnel by its
 * name, a DNS record by its comment or by pointing at devbox's tunnel. Nothing else is ever
 * changed or deleted.
 */
export const ruleRef = (name: string) => `devbox-t3-${slugOf(name)}`;
export const tunnelName = (name: string) => `devbox-${slugOf(name)}`;
export const RECORD_COMMENT = "made by devbox for T3 Code";

export const TUNNEL_MS = 120_000;

const Made = Schema.Struct({
  hostname: Schema.String,
  accountId: Schema.String,
  zoneId: Schema.String,
  published: Schema.Boolean,
});

/**
 * What the hub made for a machine. `published` is whether every step was done and the spoke took
 * the token, or may have, so the hostname may answer.
 */
export type Made = typeof Made.Type;

const Tunnels = Schema.fromJsonString(Schema.Record(Schema.String, Made));

export type Tunnels = Readonly<Record<string, Made>>;

/** What the hub made, by machine name. A file that does not parse holds nothing. */
export const loadTunnels = Effect.gen(function* () {
  const text = yield* (yield* HubStore).get("tunnels");

  const tunnels: Tunnels = Option.getOrElse(
    Option.flatMap(text, (t) => Schema.decodeUnknownOption(Tunnels)(t)),
    () => ({})
  );

  return tunnels;
});

const keptAs = (tunnels: Tunnels, name: string) =>
  Object.hasOwn(tunnels, name)
    ? name
    : Object.keys(tunnels).find((kept) => sameMachine(kept, name));

const madeFor = (tunnels: Tunnels, name: string) => {
  const kept = keptAs(tunnels, name);

  return kept === undefined ? undefined : tunnels[kept];
};

const remember = (name: string, made: Made | undefined) =>
  Effect.gen(function* () {
    const tunnels = yield* loadTunnels;
    const replaced = keptAs(tunnels, name);

    const others = Object.fromEntries(
      Object.entries(tunnels).filter(([kept]) => kept !== replaced)
    );

    const next = made === undefined ? others : { ...others, [name]: made };
    yield* (yield* HubStore).put(
      "tunnels",
      `${JSON.stringify(next, null, 2)}\n`
    );
  }).pipe(Effect.orDie);

/** The tunnel's address for the snapshot, once it may answer. */
export const tunnelOf = (tunnels: Tunnels, name: string) => {
  const made = madeFor(tunnels, name);

  return made?.published === true ? { url: `https://${made.hostname}` } : null;
};

/** Every hostname the hub made and has not taken down, with the name it was made for. */
export const madeAt = (tunnels: Tunnels) =>
  Object.entries(tunnels).map(([name, { hostname }]) => ({
    name,
    url: `https://${hostname}`,
  }));

export type Step =
  | "sign in to Cloudflare"
  | "check the hostname"
  | "add the WAF rule"
  | "create the tunnel"
  | "route the tunnel"
  | "point DNS at the tunnel"
  | "get the tunnel token"
  | "hand the tunnel to the machine"
  | "take the tunnel from the machine"
  | "delete the DNS record"
  | "delete the tunnel"
  | "delete the WAF rule";

/** A step that did not happen, and what Cloudflare or the machine said. Never a secret. */
export class StepFailed extends Schema.TaggedError<StepFailed>()("StepFailed", {
  step: Schema.String,
  said: Schema.String,
}) {}

const at =
  (step: Step) =>
  <A, R>(effect: Effect.Effect<A, CloudflareRefused, R>) =>
    Effect.mapError(
      effect,
      (error) => new StepFailed({ step, said: error.said })
    );

/** Whether the spoke took a tunnel request. `unknown` when the request went out and nothing says. */
export type Took = "yes" | "no" | "unknown";

const PASSED_ON_AND_LOST: ReadonlySet<number> = new Set([502, 504]);

/**
 * What the answer to a tunnel request says of it. A 502 or a 504 is devboxd's own, for a request it
 * passed on to its workspace agent and heard no more of.
 */
export const tookOf = (answered: Option.Option<Answer>) => {
  if (Option.isSome(okBody(answered))) {
    return "yes" satisfies Took;
  }

  return Option.exists(
    answered,
    ({ status }) => !PASSED_ON_AND_LOST.has(status)
  )
    ? ("no" satisfies Took)
    : ("unknown" satisfies Took);
};

/** What a tunnel job needs: the machine, where its T3 Code answers, and a way to its spoke. */
export interface TunnelJob {
  readonly name: string;
  /**
   * The origin the tunnel sends the hostname's requests to. cloudflared runs on the machine, so
   * this is an address of T3 Code there, or null when the hub knows none.
   */
  readonly service: string | null;
  /** The names of the hub's other machines, none of which may make the same hostname. */
  readonly others: readonly string[];
  /** Sends a signed request to the machine's spoke. */
  readonly tell: (
    action: "tunnel" | "untunnel",
    fields: Fields
  ) => Effect.Effect<Took, never, Http>;
}

const signedIn = (account: CloudflareAccount) =>
  Effect.map(
    bearerOf(account).pipe(
      Effect.mapError(
        (error) =>
          new StepFailed({ step: "sign in to Cloudflare", said: error.message })
      )
    ),
    cloudflareApi
  );

const asReply = (name: string, doing: string) => (error: StepFailed) =>
  json(502, {
    error: `${doing} ${name} stopped when devbox tried to ${error.step}: ${error.said}`,
    step: error.step,
  });

const tunnelsNamed = <
  T extends { readonly name: string; readonly config_src?: string | null },
>(
  found: readonly T[],
  name: string
) =>
  found.filter(
    (t) => t.name === name && (t.config_src ?? "cloudflare") === "cloudflare"
  );

const foreign = (hostname: string) =>
  refuse(409, `${hostname} already has a DNS record that devbox did not make.`);

const ours = (record: DnsRecord, targets: readonly string[]) =>
  record.comment === RECORD_COMMENT ||
  (record.type === "CNAME" && targets.includes(record.content ?? ""));

const ruleIn = (firewall: Option.Option<Ruleset>, ref: string) =>
  Option.getOrUndefined(firewall)?.rules?.find((r) => r.ref === ref);

const addMissing = (
  api: ReturnType<typeof cloudflareApi>,
  zoneId: string,
  firewall: Option.Option<Ruleset>,
  rule: NewRule
) => {
  if (Option.isNone(firewall)) {
    return Effect.asVoid(api.createFirewall(zoneId, rule));
  }

  return ruleIn(firewall, rule.ref) === undefined
    ? Effect.asVoid(api.addRule(zoneId, firewall.value.id, rule))
    : Effect.void;
};

/**
 * Puts T3 Code on the machine on the internet. Every step first looks for what an earlier run
 * made, so a publish that stopped half way is asked again. The WAF rule comes first, so the
 * hostname never answers without it. A rule the owner turned off is refused, not turned on, since
 * only the owner knows whether that was meant.
 */
export const publish = (job: TunnelJob) =>
  Effect.gen(function* () {
    const { name, service } = job;
    const saved = yield* loadCloudflare;

    if (Option.isNone(saved)) {
      return NO_LOGIN;
    }

    const account = saved.value;

    if (service === null) {
      return refuse(409, `${name} reports no T3 Code for a tunnel to reach.`);
    }

    if (!hostable(name, account.zone)) {
      return refuse(
        409,
        `devbox cannot make a hostname in ${account.zone} from the name ${name}.`
      );
    }

    const hostname = hostnameOf(name, account.zone);
    const tunnels = yield* loadTunnels;

    const sharing = [
      ...Object.keys(tunnels).filter(
        (other) => tunnels[other]?.hostname === hostname
      ),
      ...job.others.filter(
        (other) => hostnameOf(other, account.zone) === hostname
      ),
    ].find((other) => !sameMachine(other, name));

    if (sharing !== undefined) {
      return refuse(
        409,
        `${name} and ${sharing} would share ${hostname}. Rename one of them.`
      );
    }

    const before = madeFor(tunnels, name);

    if (before !== undefined && before.zoneId !== account.zoneId) {
      return refuse(
        409,
        `${name} is published in another zone. Unpublish it first.`
      );
    }

    const api = yield* signedIn(account);
    const { accountId, zoneId } = account;

    const made: Made = {
      hostname,
      accountId,
      zoneId,
      published: before?.published ?? false,
    };

    const url = `https://${hostname}`;

    const existing = yield* at("check the hostname")(
      api.findRecords(zoneId, hostname)
    );

    const named = tunnelsNamed(
      yield* at("create the tunnel")(
        api.findTunnels(accountId, tunnelName(name))
      ),
      tunnelName(name)
    );

    const targets = named.map((t) => `${t.id}.cfargotunnel.com`);

    if (existing.some((r) => !ours(r, targets))) {
      return foreign(hostname);
    }

    const firewall = yield* at("add the WAF rule")(api.firewall(zoneId));

    if (ruleIn(firewall, ruleRef(name))?.enabled === false) {
      return refuse(
        409,
        `The WAF rule that blocks /mcp on ${hostname} is turned off at Cloudflare. Turn it on there, or delete it and publish again, and devbox makes a new one.`
      );
    }

    yield* remember(name, made);

    const rule: NewRule = {
      ref: ruleRef(name),
      description: `devbox: no MCP on ${hostname}`,
      expression: expressionFor(hostname),
    };

    yield* at("add the WAF rule")(addMissing(api, zoneId, firewall, rule));

    const tunnel =
      named[0] ??
      (yield* at("create the tunnel")(
        api.createTunnel(accountId, tunnelName(name))
      ));

    yield* at("route the tunnel")(
      api.putIngress(accountId, tunnel.id, hostname, service)
    );

    const target = `${tunnel.id}.cfargotunnel.com`;

    const records = yield* at("point DNS at the tunnel")(
      api.findRecords(zoneId, hostname)
    );

    if (records.some((r) => !ours(r, [target]))) {
      return foreign(hostname);
    }

    const [record] = records;

    if (record === undefined) {
      yield* at("point DNS at the tunnel")(
        api.createRecord(zoneId, {
          name: hostname,
          content: target,
          comment: RECORD_COMMENT,
        })
      );
    } else if (record.type !== "CNAME" || record.content !== target) {
      yield* at("point DNS at the tunnel")(
        api.editRecord(zoneId, record.id, target)
      );
    }

    const token = yield* at("get the tunnel token")(
      api.tunnelToken(accountId, tunnel.id)
    );

    yield* remember(name, { ...made, published: true });

    const took = yield* job.tell("tunnel", { token, url });

    if (took === "no") {
      yield* remember(name, made);
    }

    if (took !== "yes") {
      return yield* new StepFailed({
        step: "hand the tunnel to the machine",
        said:
          took === "no"
            ? `${name} did not take it`
            : `${name} did not answer, so it may be public at ${url}. Unpublish it if it should not be`,
      });
    }

    return json(202, { url });
  }).pipe(
    Effect.catchTag("StepFailed", (error) =>
      Effect.succeed(asReply(job.name, "Publishing")(error))
    )
  );

/**
 * Takes the machine off the internet: the spoke stops its tunnel, then the hub deletes the DNS
 * record, the tunnel and the WAF rule, in that order, so the rule outlives the hostname. Until the
 * last of them is gone the machine still counts as public, so asking again is offered. What was made
 * for another machine whose name gives the same slug is refused, not deleted.
 */
export const unpublish = (job: TunnelJob) =>
  Effect.gen(function* () {
    const { name } = job;
    const saved = yield* loadCloudflare;

    if (Option.isNone(saved)) {
      return NO_LOGIN;
    }

    const tunnels = yield* loadTunnels;
    const before = madeFor(tunnels, name);

    const holder =
      before === undefined
        ? Object.keys(tunnels).find((other) => slugOf(other) === slugOf(name))
        : undefined;

    if (holder !== undefined) {
      return refuse(
        409,
        `${tunnels[holder]?.hostname} belongs to ${holder}. Unpublish ${holder} to take it down.`
      );
    }

    const account = saved.value;
    const accountId = before?.accountId ?? account.accountId;
    const zoneId = before?.zoneId ?? account.zoneId;
    const hostname = before?.hostname ?? hostnameOf(name, account.zone);
    const api = yield* signedIn(account);

    const took = yield* job.tell("untunnel", {});

    if (took !== "yes") {
      return yield* new StepFailed({
        step: "take the tunnel from the machine",
        said:
          took === "no"
            ? `${name} did not take it`
            : `${name} did not answer. Unpublish it again`,
      });
    }

    const named = tunnelsNamed(
      yield* at("delete the tunnel")(
        api.findTunnels(accountId, tunnelName(name))
      ),
      tunnelName(name)
    );

    const targets = named.map((t) => `${t.id}.cfargotunnel.com`);

    const records = yield* at("delete the DNS record")(
      api.findRecords(zoneId, hostname)
    );

    yield* at("delete the DNS record")(
      Effect.forEach(
        records.filter((r) => ours(r, targets)),
        (r) => api.deleteRecord(zoneId, r.id),
        { discard: true }
      )
    );
    yield* at("delete the tunnel")(
      Effect.forEach(named, (t) => api.deleteTunnel(accountId, t.id), {
        discard: true,
      })
    );
    yield* at("delete the WAF rule")(
      Effect.gen(function* () {
        const firewall = yield* api.firewall(zoneId);

        if (Option.isNone(firewall)) {
          return;
        }

        const rules = (firewall.value.rules ?? []).filter(
          (r) => r.ref === ruleRef(name)
        );

        yield* Effect.forEach(
          rules,
          (r) => api.deleteRule(zoneId, firewall.value.id, r.id),
          {
            discard: true,
          }
        );
      })
    );
    yield* remember(name, undefined);

    return {
      status: 204,
      headers: { "cache-control": "no-store" },
      body: "",
    } satisfies Reply;
  }).pipe(
    Effect.catchTag("StepFailed", (error) =>
      Effect.succeed(asReply(job.name, "Unpublishing")(error))
    )
  );

/**
 * Deletes at Cloudflare what the hub made for `name`, without asking a machine, which may be gone,
 * offline or have another name. Without its tunnel the hostname leads nowhere, whatever still runs
 * on the machine.
 */
export const takeDown = (name: string) =>
  unpublish({
    name,
    service: null,
    others: [],
    tell: () => Effect.succeed("yes"),
  });
