import type { ReactNode } from "react";

import type { Command as HubCommand } from "@/components/command";
import type { DocsLink as HubDocsLink } from "@/components/docs-link";
import type { SeverityMark as HubSeverityMark } from "@/components/mark";
import { Unread } from "@/components/unread-lines";
import type { UnreadAsked } from "@/components/unread-lines";
import {
  githubCallbackUrl,
  githubSettings,
  githubSettingsText,
} from "@/lib/sign-in-settings";
import { HUB_KEY_COMMAND } from "@/lib/worker-secrets";

export interface Lending {
  /** What the hub's other pages use too, which this file does not import itself. */
  readonly lent: {
    readonly Command: typeof HubCommand;
    readonly DocsLink: typeof HubDocsLink;
    readonly SeverityMark: typeof HubSeverityMark;
    readonly storeKeyCommand: string;
  };
}

const Code = ({ children }: { readonly children: string }) => (
  <code className="text-fg font-mono text-sm whitespace-nowrap">
    {children}
  </code>
);

const SetUpStep = ({
  children,
  title,
}: {
  readonly children?: ReactNode;
  readonly title: ReactNode;
}) => (
  <li className="marker:text-muted pl-1">
    <p className="text-fg text-sm leading-normal">{title}</p>
    {children}
  </li>
);

const NotSetUp = ({
  lent: { Command, DocsLink, storeKeyCommand },
  origin,
}: Lending & { readonly origin: string }) => (
  <div className="mt-6 flex flex-col gap-4">
    <h1 className="font-heading text-lg">GitHub sign-in is not set up</h1>
    <ol className="flex list-decimal flex-col gap-4 pl-4 text-sm">
      <SetUpStep title="Make a GitHub OAuth app with this callback URL.">
        <div className="mt-2">
          <Command text={githubCallbackUrl(origin)} />
        </div>
      </SetUpStep>
      <SetUpStep title="Give the hub these four settings.">
        <div className="mt-2">
          <Command text={githubSettingsText(origin)} />
        </div>
        <dl className="mt-3 flex flex-col gap-2 leading-normal">
          {githubSettings(origin).map(({ about, name }) => (
            <div key={name}>
              <dt className="text-fg font-mono text-sm">{name}</dt>
              <dd className="text-muted">{about}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted mt-2 leading-normal">
          <Code>gh api user --jq .id</Code> prints the id of the account gh is
          signed in as.
        </p>
      </SetUpStep>
      <SetUpStep
        title={
          <>
            On a hub machine, add them to <Code>~/.config/devbox/hub/env</Code>{" "}
            and restart <Code>devbox-hub.service</Code>. On Cloudflare, set each
            one with <Code>npx wrangler secret put NAME</Code>, in a checkout of
            your fork after <Code>npx wrangler login</Code>.
          </>
        }
      />
      <SetUpStep title="On Cloudflare, give the Worker its two keys too. No machine can join, and nothing is kept, without them.">
        <div className="mt-2 flex flex-col gap-2">
          <Command text={HUB_KEY_COMMAND} />
          <Command text={storeKeyCommand} />
        </div>
      </SetUpStep>
    </ol>
    <p className="text-muted text-sm leading-normal">
      All set, and this page is still here? The hub’s log says which setting is
      wrong. <DocsLink to="hub.md#sign-in-with-github">Set up sign-in</DocsLink>
    </p>
  </div>
);

const NoHubKey = ({ lent: { Command, DocsLink } }: Lending) => (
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

const NoStoreKey = ({ lent: { Command, storeKeyCommand } }: Lending) => (
  <div className="flex flex-col gap-3">
    <p>
      This hub has no key to seal an address with yet, so it cannot keep one.
      Run this once in a checkout of your fork, after{" "}
      <code className="font-mono">npx wrangler login</code>.
    </p>
    <Command text={storeKeyCommand} />
    <p className="text-muted">
      It sets HUB_STORE_KEY, a secret of the hub’s Worker.
    </p>
  </div>
);

const LOGS = {
  devboxd: "sudo journalctl -u devboxd",
  spoke: "journalctl --user -u devbox-spoke",
};

const NotJoined = ({ daemon }: { readonly daemon: keyof typeof LOGS }) => (
  <>
    Nothing yet? What the command printed says where it stopped. If it ended
    well, <code className="font-mono">{LOGS[daemon]}</code> on the machine says
    why it cannot reach this hub.
  </>
);

/** What a hub lacks, what a machine cannot read, and what to look at when one does not come. */
export type HelpAsked =
  | ({ readonly kind: "unread-lines" } & UnreadAsked)
  | { readonly daemon: keyof typeof LOGS; readonly kind: "not-joined" }
  | { readonly kind: "no-hub-key" }
  | { readonly kind: "no-store-key" }
  | { readonly kind: "not-set-up"; readonly origin: string }
  | { readonly kind: "unsaid-hub-key" };

/** What to do about something that most visitors never meet. */
export const HelpText = (props: HelpAsked & Lending) => {
  switch (props.kind) {
    case "no-hub-key": {
      return <NoHubKey lent={props.lent} />;
    }

    case "no-store-key": {
      return <NoStoreKey lent={props.lent} />;
    }

    case "not-joined": {
      return <NotJoined daemon={props.daemon} />;
    }

    case "not-set-up": {
      return <NotSetUp lent={props.lent} origin={props.origin} />;
    }

    case "unread-lines": {
      return <Unread {...props} />;
    }

    case "unsaid-hub-key": {
      return "This hub does not say its key. Update devbox on the hub machine to see the command that adds a machine.";
    }

    default: {
      return props satisfies never;
    }
  }
};
