import Image from "next/image";
import { useSyncExternalStore } from "react";

import { BrandMark, EntryMark, SystemMark } from "@/components/brand";
import { serviceBrand } from "@/lib/brands";
import { monogramOf } from "@/lib/marks";
import {
  isSiteIconThere,
  noteSiteIcon,
  siteIconIn,
  siteIconsOf,
  subscribeSiteIcons,
} from "@/lib/site-icon";
import type { SitedProject } from "@/lib/site-icon";
import type { Subject } from "@/lib/subject";

const MARK = 16;
const PICTURE = 32;

interface ProjectMarkProps {
  className?: string;
  project: SitedProject;
}

/**
 * A project's own mark: the icon its site has, or the first letter of its name while that loads,
 * where the site has none, and before the project is live.
 */
export const ProjectMark = ({
  className = "size-4",
  project,
}: ProjectMarkProps) => {
  const addresses = siteIconsOf(project);
  const icon = () => siteIconIn(addresses);
  const src = useSyncExternalStore(subscribeSiteIcons, icon, icon);
  const there = () => isSiteIconThere(src);
  const isThere = useSyncExternalStore(subscribeSiteIcons, there, there);

  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 *:col-start-1 *:row-start-1 ${className}`}
    >
      {isThere ? null : (
        <span
          className="bg-fg/4 text-muted outline-line text-tiny grid place-items-center overflow-hidden rounded-(--radius-icon) leading-none font-medium outline outline-1 -outline-offset-1 before:content-[attr(data-monogram)]"
          data-monogram={monogramOf(project.name)}
        />
      )}
      {src === null ? null : (
        <Image
          alt=""
          className={`site-icon size-full object-contain ${isThere ? "" : "opacity-0"}`}
          height={PICTURE}
          key={src}
          loading="lazy"
          onError={() => {
            noteSiteIcon(src, "missing");
          }}
          onLoad={() => {
            noteSiteIcon(src, "there");
          }}
          referrerPolicy="no-referrer"
          src={src}
          unoptimized
          width={PICTURE}
        />
      )}
    </span>
  );
};

interface SubjectMarkProps {
  className?: string;
  subject: Subject;
}

/** What something is, by its own mark, beside its name: the same one wherever the page names it. */
export const SubjectMark = ({
  className = "size-4",
  subject,
}: SubjectMarkProps) => {
  switch (subject.kind) {
    case "database": {
      return (
        <BrandMark
          brand={
            subject.database === null
              ? null
              : serviceBrand(subject.database.engine)
          }
          className={`shrink-0 ${className}`}
          fallback="storage"
        />
      );
    }

    case "entry": {
      return (
        <span
          className={`grid shrink-0 place-items-center *:size-full! ${className}`}
        >
          <EntryMark id={subject.id} size={MARK} />
        </span>
      );
    }

    case "machine": {
      return <SystemMark className={className} machine={subject.machine} />;
    }

    case "project": {
      return <ProjectMark className={className} project={subject.project} />;
    }

    default: {
      return subject satisfies never;
    }
  }
};
