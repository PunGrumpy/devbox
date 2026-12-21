import { ArrowIcon } from "@/components/icons";
import { Card, Section } from "@/components/layout";
import { PROVIDERS, REPO, readme } from "@/lib/content";

const More = ({ href, label }: { href: string; label: string }) => (
  <a
    className="text-fg hover:text-muted rounded-chip mt-auto inline-flex h-11 w-fit items-center gap-1 pt-4 text-sm font-medium transition-colors duration-200"
    href={href}
    rel="noreferrer"
    target="_blank"
  >
    {label}
    <ArrowIcon className="size-3.5" />
  </a>
);

const CARD = "flex flex-col p-6 md:p-8";

export const Providers = () => (
  <Section
    id="providers"
    title="A VPS, a hosted box, or the computer under your desk."
  >
    <ul className="wide:grid-cols-3 grid gap-3 md:gap-6">
      {PROVIDERS.map(({ body, href, name, script }) => (
        <Card className={CARD} key={name}>
          <h3 className="font-heading text-lg">
            <a
              className="hover:text-muted rounded-chip -my-2 inline-block py-2 transition-colors duration-200"
              href={href}
              rel="noreferrer"
              target="_blank"
            >
              {name}
            </a>
          </h3>
          <p className="text-muted mt-2 text-base">{body}</p>
          <More href={`${REPO}/blob/main/${script}`} label={script} />
        </Card>
      ))}
      <Card className={CARD}>
        <h3 className="font-heading text-lg">Any Linux machine with systemd</h3>
        <p className="text-muted mt-2 text-base">
          Your own hardware, a VPS or a VM in your own cloud. Run the install
          command.
        </p>
        <More href={readme("set-up-a-machine")} label="Set up a machine" />
      </Card>
    </ul>
  </Section>
);
