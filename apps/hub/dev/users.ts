import { createHash } from "node:crypto";

import type { FakeMachine } from "./fake-hub";

type Users = NonNullable<FakeMachine["users"]>;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const before = (now: number, ms: number) => new Date(now - ms).toISOString();

const keyOf = (comment: string | null, type = "ssh-ed25519") => ({
  comment,
  type,
  fingerprint: `SHA256:${createHash("sha256")
    .update(`${type} ${comment}`)
    .digest("base64")
    .replace("=", "")}`,
});

/** Three people: one who may use sudo and runs devbox, one who may, and one who logs in to deploy. */
export const threeUsers = (now: number) =>
  ({
    more: 0,
    others: [
      { admin: true, lastLogin: before(now, 3 * DAY_MS), name: "mint" },
      { admin: false, lastLogin: before(now, 26 * DAY_MS), name: "deploy" },
    ],
    own: {
      admin: true,
      keys: {
        listed: [
          keyOf("laptop"),
          keyOf("phone"),
          keyOf("dev@build-2", "ssh-rsa"),
        ],
        more: 0,
      },
      lastLogin: before(now, 2 * HOUR_MS),
      name: "dev",
    },
  }) satisfies Users;

/** Two people, where nothing says devbox's may use sudo, and the other has never logged in. */
export const twoUsers = (now: number) =>
  ({
    more: 0,
    others: [{ admin: true, name: "ubuntu" }],
    own: {
      admin: false,
      keys: { listed: [keyOf("laptop")], more: 0 },
      lastLogin: before(now, 9 * HOUR_MS),
      name: "dev",
    },
  }) satisfies Users;

/** One person, who has no key. */
export const oneUser = (now: number) =>
  ({
    more: 0,
    others: [],
    own: {
      admin: true,
      keys: { listed: [], more: 0 },
      lastLogin: before(now, 5 * DAY_MS),
      name: "dev",
    },
  }) satisfies Users;

const LONG_USER = "aleksandra.wisniewska-kowalczyk-platform-operations-eu-w";

const SOME = 50;
const ADMINS = 4;
const KEYS = 20;

/** As many people and keys as a report carries, with names as long as they come. */
export const worstUsers = (now: number) =>
  ({
    more: 214,
    others: Array.from({ length: SOME }, (_, index) => ({
      admin: index < ADMINS,
      lastLogin: before(now, index * index * HOUR_MS),
      name:
        index === 0
          ? `${LONG_USER}-2`
          : `user-${String(index).padStart(4, "0")}`,
    })),
    own: {
      admin: true,
      keys: {
        listed: Array.from({ length: KEYS }, (_, index) =>
          index === 0
            ? keyOf(
                "Aleksandra’s laptop, the old one in the Kraków office, to remove",
                "sk-ssh-ed25519@openssh.com"
              )
            : keyOf(index === 1 ? null : `ci-runner-${index}`)
        ),
        more: 31,
      },
      lastLogin: before(now, 0),
      name: LONG_USER,
    },
  }) satisfies Users;
