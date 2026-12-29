import { Command } from "@/components/command";
import { DocsLink } from "@/components/docs-link";
import { HUB_KEY_COMMAND } from "@/lib/worker-secrets";

/** Where a hub on Cloudflare has no key yet, so nothing can join it: what gives it one. */
export const NoHubKey = () => (
  <div className="flex flex-col gap-3">
    <p>
      This hub has no key yet, and a new machine has to know which key to trust.
      Run this once in a checkout of your fork, after{" "}
      <code className="text-fg font-mono">npx wrangler login</code>, then load
      this page again.
    </p>
    <Command text={HUB_KEY_COMMAND} />
    <p>
      <DocsLink to="cloudflare.md#run-the-hub-on-cloudflare-workers">
        Every secret of the hub
      </DocsLink>
    </p>
  </div>
);
