import { ArrowIcon } from "@/components/icons";
import { Section } from "@/components/layout";
import { PROVIDERS, REPO, readme } from "@/lib/content";

const CARD = "bg-card rounded-card flex flex-col p-6 md:p-7";

const More = ({ href, label }: { href: string; label: string }) => (
  <a
    className="text-label text-fg hover:text-fg-2 mt-auto inline-flex w-fit items-center gap-1 rounded-md pt-8 font-medium transition-colors duration-200"
    href={href}
    rel="noreferrer"
    target="_blank"
  >
    {label}
    <ArrowIcon className="size-3.5" />
  </a>
);

export const Providers = () => (
  <Section id="providers" label="Bring any Linux machine">
    <h2
      className="text-section md:text-section-lg font-heading mt-4 max-w-[24ch]"
      id="providers-title"
    >
      A VPS, a hosted box, or the computer under your desk.
    </h2>
    <p className="text-lead text-fg-2 mt-4 max-w-[60ch]">
      A provider is where a machine comes from. devbox has a start script for
      two hosted boxes, and the install command works on any other Linux
      machine.
    </p>
    <ul className="mt-10 grid gap-3 md:grid-cols-3 md:gap-6">
      {PROVIDERS.map(({ body, href, name, script }) => (
        <li className={CARD} key={name}>
          <h3 className="text-h3 font-heading">
            <a
              className="hover:text-fg-2 rounded-md transition-colors duration-200"
              href={href}
              rel="noreferrer"
              target="_blank"
            >
              {name}
            </a>
          </h3>
          <p className="text-copy text-body mt-3">{body}</p>
          <p className="text-tiny text-fg-2 mt-4 font-mono">{script}</p>
          <More href={`${REPO}/blob/main/${script}`} label="Read the script" />
        </li>
      ))}
      <li className={CARD}>
        <h3 className="text-h3 font-heading">Any Linux machine with systemd</h3>
        <p className="text-copy text-body mt-3">
          Your own hardware, a VPS or a VM in your own cloud. Run the install
          command, and devbox up sets the machine up and keeps it running.
        </p>
        <More href={readme("set-up-a-machine")} label="Set up a machine" />
      </li>
    </ul>
  </Section>
);
