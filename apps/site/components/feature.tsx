import type { ReactNode } from "react";

import { ArrowIcon } from "@/components/icons";
import { Card } from "@/components/layout";

/** A quiet link at the foot of a card, to the page or the file that says more. */
export const More = ({ href, label }: { href: string; label: string }) => (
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

interface FeatureProps {
  children: ReactNode;
  mock: ReactNode;
  title: string;
}

/** A card that says one thing devbox does, over a picture of it that the card's edge crops. */
export const Feature = ({ children, mock, title }: FeatureProps) => (
  <Card className="flex flex-col overflow-hidden">
    <div className="p-6 pb-0 md:p-8 md:pb-0">
      <h3 className="font-heading text-lg">{title}</h3>
      <p className="text-muted mt-2 text-base">{children}</p>
    </div>
    <div className="relative mt-6 min-h-32 flex-1 md:min-h-48">{mock}</div>
  </Card>
);
