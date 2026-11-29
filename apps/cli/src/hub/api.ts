import { Option, Schema } from "effect";

import { enroll, joined, MachineName, take } from "./enroll.ts";
import type { Kv } from "./enroll.ts";
import {
  bearerOf,
  crossSite,
  json,
  LOGGED_OUT,
  loggedIn,
  login,
  logout,
  refuse,
} from "./login.ts";
import type { HubRequest, Reply } from "./login.ts";
import { served } from "./sample.ts";
import type { Attachment } from "./sample.ts";
import { FromSpoke } from "./wire.ts";
import type { Up } from "./wire.ts";

/** What the hub on Cloudflare knows when it answers a request. */
export interface EdgeHub {
  /** The `HUB_TOKEN` secret, null when it is not set. */
  readonly token: string | null;
  readonly kv: Kv;
  readonly attachments: () => readonly Attachment[];
  /** Milliseconds since the epoch. */
  readonly now: number;
}

/** The reply, or the machine whose socket to accept. */
export type Routed = Reply | { readonly accept: string };

/** The most of a request body the hub reads. */
export const MAX_BODY_BYTES = 1024;

const Enrolling = Schema.fromJsonString(Schema.Struct({ name: MachineName }));
const Taking = Schema.fromJsonString(Schema.Struct({ code: Schema.String }));

const onlyPost = refuse(405, "Use POST.", { allow: "POST" });
const onlyGet = refuse(405, "Use GET.", { allow: "GET" });

const tooLong = refuse(413, "The hub does not read that much.", {
  connection: "close",
});

const STRICT = { onExcessProperty: "error" } as const;

const enrolling = (request: HubRequest, hub: EdgeHub) => {
  if (request.body === null) {
    return tooLong;
  }

  return Option.match(
    Schema.decodeUnknownOption(Enrolling)(request.body, STRICT),
    {
      onNone: () => refuse(400, 'Send {"name": "<machine name>"}.'),
      onSome: ({ name }) => {
        const { code, expiresAt } = enroll(hub.kv, name, hub.now);

        return json(201, {
          name,
          code,
          expiresAt: new Date(expiresAt).toISOString(),
        });
      },
    }
  );
};

const taking = (request: HubRequest, hub: EdgeHub) => {
  if (request.body === null) {
    return tooLong;
  }

  return Option.match(
    Schema.decodeUnknownOption(Taking)(request.body, STRICT),
    {
      onNone: () => refuse(400, 'Send {"code": "<one-time code>"}.'),
      onSome: ({ code }) =>
        Option.match(take(hub.kv, code, hub.now), {
          onNone: () =>
            refuse(
              403,
              "That code is spent, expired or unknown. Make a new one on the page."
            ),
          onSome: (joining) => json(200, joining),
        }),
    }
  );
};

const spoke = (request: HubRequest, hub: EdgeHub) => {
  if (request.headers.upgrade?.toLowerCase() !== "websocket") {
    return refuse(426, "Open a WebSocket.", { upgrade: "websocket" });
  }

  const sent = bearerOf(request);
  const name = sent === undefined ? Option.none() : joined(hub.kv, sent);

  return Option.match(name, {
    onNone: () =>
      refuse(401, "Send this machine's join token as a bearer.", {
        "www-authenticate": "Bearer",
      }),
    onSome: (accept) => ({ accept }) satisfies Routed,
  });
};

const NOT_YET = refuse(
  501,
  "The hub on Cloudflare does not act on machines or keep a Cloudflare login yet."
);

const loggedInRoute = (request: HubRequest, hub: EdgeHub, pathname: string) => {
  const { method } = request;

  if (pathname === "/api/logout") {
    return method === "POST" ? logout(request) : onlyPost;
  }

  if (pathname === "/api/machines") {
    return method === "GET"
      ? ({
          status: 200,
          headers: {
            "cache-control": "no-store",
            "content-type": "application/json; charset=utf-8",
          },
          body: `${JSON.stringify(served(hub.kv, hub.attachments(), hub.now), null, 2)}\n`,
        } satisfies Reply)
      : onlyGet;
  }

  if (pathname === "/api/enroll") {
    return method === "POST" ? enrolling(request, hub) : onlyPost;
  }

  if (pathname.startsWith("/api/machines/") || pathname === "/api/cloudflare") {
    return NOT_YET;
  }

  return refuse(404, "Nothing is here.");
};

/**
 * The reply to a request to the hub on Cloudflare. A login, a one-time code and a spoke's
 * socket need no login. Everything else does, and nothing that changes something is taken from a
 * page on another site.
 */
export const route = (request: HubRequest, hub: EdgeHub) => {
  const { token } = hub;
  const { pathname } = new URL(request.url, "http://hub");

  if (token === null || token === "") {
    return refuse(503, "Set the HUB_TOKEN secret on the Worker.");
  }

  if (crossSite(request)) {
    return refuse(403, "This request came from a page on another site.");
  }

  if (pathname === "/api/login") {
    return request.method === "POST"
      ? login(request, token, hub.now)
      : onlyPost;
  }

  if (pathname === "/api/enroll/take") {
    return request.method === "POST" ? taking(request, hub) : onlyPost;
  }

  if (pathname === "/api/spoke") {
    return request.method === "GET" ? spoke(request, hub) : onlyGet;
  }

  if (!loggedIn(request, token, hub.now)) {
    return LOGGED_OUT;
  }

  return loggedInRoute(request, hub, pathname);
};

/** The most of one frame the hub reads, which leaves room in a socket's 16 KiB attachment. */
export const MAX_FRAME_BYTES = 12 * 1024;

/** What a frame from a spoke means: a report to keep, an answer, or a reason to close the socket. */
export type Heard =
  | { readonly kind: "report"; readonly attachment: Attachment }
  | { readonly kind: "answer"; readonly answer: Up }
  | {
      readonly kind: "refused";
      readonly code: number;
      readonly reason: string;
    };

const refused = (code: number, reason: string) =>
  ({ kind: "refused", code, reason }) satisfies Heard;

/** A report is kept under the name the machine enrolled as, whatever name it gives. */
export const heard = (attachment: Attachment, frame: string, now: number) => {
  if (new TextEncoder().encode(frame).length > MAX_FRAME_BYTES) {
    return refused(1009, "A frame is not that long.");
  }

  return Option.match(Schema.decodeUnknownOption(FromSpoke)(frame), {
    onNone: () => refused(1007, "That is not a frame the hub reads."),
    onSome: (decoded) =>
      "id" in decoded
        ? ({ kind: "answer", answer: decoded } satisfies Heard)
        : ({
            kind: "report",
            attachment: {
              name: attachment.name,
              latest: {
                report: { ...decoded, name: attachment.name },
                receivedAt: now,
              },
            },
          } satisfies Heard),
  });
};
