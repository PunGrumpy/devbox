"use client";

import Image from "next/image";
import { useState } from "react";

import { monogramOf } from "@/lib/marks";

const PICTURE = 20;

interface OwnerPictureProps {
  lit: boolean;
  owner: string;
}

/** The picture of who keeps a skill, by their name on GitHub, or its first letter. */
export const OwnerPicture = ({ lit, owner }: OwnerPictureProps) => {
  const [failed, setFailed] = useState(false);

  return (
    <span
      aria-hidden="true"
      className={`bg-fg/4 grid size-5 shrink-0 place-items-center overflow-hidden rounded-full transition-[filter,opacity] duration-(--speed-quick) ease-(--ease-out) motion-reduce:transition-none ${lit ? "opacity-100 grayscale-0" : "opacity-55 grayscale"}`}
    >
      {failed ? (
        <span
          className="text-muted text-xs leading-none before:content-[attr(data-monogram)]"
          data-monogram={monogramOf(owner)}
        />
      ) : (
        <Image
          alt=""
          className="size-full object-cover"
          height={PICTURE}
          loading="lazy"
          onError={() => {
            setFailed(true);
          }}
          referrerPolicy="no-referrer"
          src={`https://github.com/${encodeURIComponent(owner)}.png?size=${PICTURE * 2}`}
          unoptimized
          width={PICTURE}
        />
      )}
    </span>
  );
};
