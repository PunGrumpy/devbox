import { z } from "zod";

import {
  MAX_PLACES,
  NOTICE_KINDS,
  nameProblem,
  serviceAt,
} from "@/lib/notice-places";
import type { NoticePlace } from "@/lib/notice-places";

import { datasetOf } from "./datasets";
import type { Dataset } from "./datasets";

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_NOT_SENT = 422;
const HTTP_UNAVAILABLE = 503;

const TEST_MS = 1500;
const NO_ANSWER_MS = 10_000;

const NO_KEY = /(?:^|;\s*)devbox-store-key=none/u;

const NO_STORE_KEY =
  "Set the HUB_STORE_KEY secret on the Worker to 32 or more random characters, such as the output of openssl rand -base64 32. The hub seals the logins and addresses you connect with it.";

const LABEL = {
  discord: "Discord",
  ntfy: "ntfy",
  slack: "Slack",
  webhook: "The other side",
} satisfies Record<NoticePlace["service"], string>;

const gone = (service: NoticePlace["service"]) =>
  `${LABEL[service]} does not take notices at this address (404). Make a new webhook there and put its address here.`;

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

interface Kept extends Omit<NoticePlace, "kinds" | "newerKinds" | "service"> {
  readonly kinds: readonly string[];
  readonly service: string;
}

const place = (
  id: string,
  name: string,
  host: string,
  kinds: readonly string[],
  over: Partial<Kept> = {}
) =>
  ({
    id,
    name,
    addedAt: minutesAgo(9 * 24 * 60),
    addedBy: "made-up-user",
    host,
    kinds: [...kinds],
    last: { at: minutesAgo(140), trouble: null },
    service: serviceAt(host),
    ...over,
  }) satisfies Kept;

const kept = new Map<Dataset, readonly Kept[]>([
  [
    "demo",
    [
      place("1", "Team chat", "hooks.slack.com", [
        "machines",
        "projects",
        "backups",
      ]),
      place("2", "Phone", "ntfy.sh", ["machines"]),
      place("3", "On call", "discord.com", ["projects", "usage", "services"], {
        last: { at: minutesAgo(12), trouble: gone("discord") },
      }),
    ],
  ],
  ["one", [place("1", "Slack", "hooks.slack.com", ["machines"])]],
  [
    "worst",
    [
      place(
        "999999999999999",
        "Customer onboarding EU West 1 release and incident channel 2",
        "hooks.slack.com",
        NOTICE_KINDS,
        {
          addedBy: "aleksandra-wisniewska-kowalczyk-dev-ops",
          last: {
            at: minutesAgo(3),
            trouble:
              "The hub can no longer read this address. Put it in again.",
          },
        }
      ),
      place("2", "X", "hooks.slack.com", ["programs"], { last: null }),
      place(
        "3",
        "notifications_customer_onboarding_production_eu_west_1_alerts",
        "webhook-receiver.internal-tools.customer-onboarding.example.com:8443",
        ["machines", "services", "programs"],
        { last: { at: minutesAgo(1), trouble: gone("webhook") } }
      ),
      place("4", "Ops ntfy", "ntfy.example.org", ["usage"], {
        last: { at: minutesAgo(2), trouble: "The other side answered 500." },
      }),
      place(
        "5",
        "Release room",
        "teams.example.com",
        ["projects", "certificates"],
        { service: "teams" }
      ),
    ],
  ],
  [
    "many",
    Array.from({ length: MAX_PLACES }, (_, index) =>
      place(String(index + 1), `Channel ${index + 1}`, "hooks.slack.com", [
        "machines",
        "projects",
      ])
    ),
  ],
]);

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status });

const changingSchema = z.object({
  address: z.string().optional(),
  kinds: z.array(z.string()).min(1),
  name: z.string(),
});

const addingSchema = changingSchema.extend({ address: z.string() });

const FAILING = /gone|slow/u;

const testAt = async (address: string) => {
  const failing = FAILING.exec(address)?.[0];

  await Bun.sleep(failing === "slow" ? NO_ANSWER_MS : TEST_MS);

  const service = serviceAt(new URL(address).host);

  if (failing === undefined) {
    return null;
  }

  return failing === "slow"
    ? `${LABEL[service]} did not answer.`
    : gone(service);
};

const save = async (
  request: Request,
  places: readonly Kept[],
  was: Kept | null
) => {
  const sent: unknown = await request.json();

  const body =
    was === null
      ? addingSchema.safeParse(sent)
      : changingSchema.safeParse(sent);

  if (!body.success) {
    return refuse(HTTP_BAD_REQUEST, "Send a name, kinds and an address.");
  }

  const { address, kinds, name } = body.data;
  const others = places.filter((each) => each !== was);

  if (nameProblem(name, others) !== null) {
    return refuse(
      HTTP_CONFLICT,
      `This hub sends notices to a place named ${name} already. Pick another name.`
    );
  }

  if (was === null && places.length >= MAX_PLACES) {
    return refuse(
      HTTP_CONFLICT,
      `This hub sends notices to ${MAX_PLACES} places at most. Remove one first.`
    );
  }

  let saved = {
    ...(was ?? place(String(Date.now()), name, "", kinds)),
    kinds,
    name,
  };

  if (address !== undefined) {
    if (NO_KEY.test(request.headers.get("cookie") ?? "")) {
      return refuse(HTTP_UNAVAILABLE, NO_STORE_KEY);
    }

    const trouble = await testAt(address);

    if (trouble !== null) {
      return refuse(HTTP_NOT_SENT, `${trouble} Nothing was saved.`);
    }

    const { host } = new URL(address);

    saved = {
      ...saved,
      addedAt: was?.addedAt ?? minutesAgo(0),
      host,
      last: { at: minutesAgo(0), trouble: null },
      service: serviceAt(host),
    };
  }

  kept.set(
    datasetOf(request),
    was === null
      ? [...places, saved]
      : places.map((each) => (each === was ? saved : each))
  );

  return Response.json(saved);
};

export const noticePlacesRoute = async (
  request: Request,
  id: string | undefined
) => {
  const dataset = datasetOf(request);
  const places = kept.get(dataset) ?? [];

  if (id === undefined) {
    return request.method === "POST"
      ? await save(request, places, null)
      : Response.json({
          canSave: !NO_KEY.test(request.headers.get("cookie") ?? ""),
          places,
        });
  }

  const found = places.find((each) => each.id === id);

  if (found === undefined) {
    return refuse(
      HTTP_NOT_FOUND,
      "This hub sends notices to no place with that id."
    );
  }

  if (request.method === "PUT") {
    return await save(request, places, found);
  }

  if (request.method === "DELETE") {
    kept.set(
      dataset,
      places.filter((each) => each !== found)
    );

    return Response.json(found);
  }

  await Bun.sleep(TEST_MS);

  const tested = {
    ...found,
    last: { at: minutesAgo(0), trouble: found.last?.trouble ?? null },
  } satisfies Kept;

  kept.set(
    dataset,
    places.map((each) => (each === found ? tested : each))
  );

  return Response.json(tested);
};
