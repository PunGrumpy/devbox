/** What gives a hub on Cloudflare the key it signs with, which `docs/cloudflare.md` says too. */
export const HUB_KEY_COMMAND =
  "openssl genpkey -algorithm ed25519 | npx wrangler secret put HUB_KEY";
