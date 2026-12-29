const NO_KEY = /(?:^|;\s*)devbox-store-key=none/u;

export const NO_STORE_KEY =
  "Set the HUB_STORE_KEY secret on the Worker to 32 or more random characters, such as the output of openssl rand -base64 32. The hub seals the logins and addresses you connect with it.";

/** Whether the hub has something to seal with, which the `devbox-store-key=none` cookie takes away. */
export const hasStoreKey = (request: Request) =>
  !NO_KEY.test(request.headers.get("cookie") ?? "");
