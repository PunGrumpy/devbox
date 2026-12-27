import { requestSignInWay } from "@/lib/auth";
import type { FetchLike } from "@/lib/auth";
import { isEmail, requestLook, requestTake } from "@/lib/invites";
import type { InviteLook } from "@/lib/invites";
import type { Role } from "@/lib/roles";

interface Opened {
  readonly look: InviteLook;
}

interface Known extends Opened {
  readonly login: string;
}

/** Where somebody who opened an invite's link stands. */
export type Standing =
  | { readonly kind: "gone" }
  | { readonly kind: "in" }
  | { readonly kind: "unread"; readonly message: string }
  | (Known & { readonly isMember: boolean; readonly kind: "other-account" })
  | (Known & { readonly kind: "member"; readonly role: Role | undefined })
  | (Known & { readonly kind: "ready" })
  | (Opened & { readonly kind: "signed-out" });

const isFor = ({ for: invited }: InviteLook, login: string) =>
  isEmail(invited) || invited.toLowerCase() === login.toLowerCase();

const take = async (token: string, known: Known, request: FetchLike) => {
  const taken = await requestTake(token, request);

  if (taken.kind === "failed") {
    return { kind: "unread", message: taken.message } satisfies Standing;
  }

  if (taken.kind === "other-account") {
    return {
      ...known,
      isMember: false,
      kind: "other-account",
    } satisfies Standing;
  }

  return (
    taken.kind === "signed-out"
      ? { kind: "signed-out", look: known.look }
      : { kind: taken.kind }
  ) satisfies Standing;
};

/**
 * Asks who is signed in and what the invite says. A guest who pressed the button before GitHub
 * `isWanted` gets it taken at once, whatever login the invite names: the hub goes by the account's
 * id, and a login can change.
 */
export const requestStanding = async (
  { isWanted, token }: { readonly isWanted: boolean; readonly token: string },
  request: FetchLike = fetch
) => {
  const [way, looked] = await Promise.all([
    requestSignInWay(request),
    requestLook(token, request),
  ]);

  if (looked.kind !== "open") {
    return looked satisfies Standing;
  }

  const { look } = looked;
  const user = way.signIn === "ready" ? way.user : null;
  const guest = way.signIn === "ready" ? way.guest : null;
  const login = user?.login ?? guest?.login;

  if (login === undefined) {
    return { look, kind: "signed-out" } satisfies Standing;
  }

  const known = { login, look } satisfies Known;

  if (user === null && isWanted) {
    return await take(token, known, request);
  }

  if (!isFor(look, login)) {
    return {
      ...known,
      isMember: user !== null,
      kind: "other-account",
    } satisfies Standing;
  }

  return (
    user === null
      ? { ...known, kind: "ready" }
      : { ...known, kind: "member", role: user.role }
  ) satisfies Standing;
};
