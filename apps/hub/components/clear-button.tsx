"use client";

import { useEffect, useState } from "react";

import { useAnchor } from "@/components/actions";
import { Refusal } from "@/components/mark";
import { clearPart } from "@/components/storage-part";
import type { Room } from "@/components/use-room";
import { NOT_LOADED } from "@/lib/storage-brief";

const ask = () => {
  void clearPart.ask();
};

interface ClearButtonProps {
  className: string;
  room: Room;
}

/** Clear space, which asks first. What it needs for that comes as the pointer or the focus comes near. */
export const ClearButton = ({
  className,
  room: { canClear, drawn, hasFailed },
}: ClearButtonProps) => {
  const { attach, element } = useAnchor();
  const [isAsking, setIsAsking] = useState(false);

  useEffect(() => {
    const near = element?.closest("li, section");

    near?.addEventListener("pointerenter", ask);

    return () => {
      near?.removeEventListener("pointerenter", ask);
    };
  }, [element]);

  return (
    <>
      <button
        aria-busy={isAsking && drawn === null && !hasFailed}
        aria-disabled={!canClear}
        className={className}
        onClick={() => {
          setIsAsking(canClear && (drawn === null || !isAsking));
          ask();
          void clearPart.again();
        }}
        onFocus={ask}
        ref={attach}
        type="button"
      >
        Clear space
      </button>
      {drawn === null ? null : (
        <drawn.code.Question
          anchor={element}
          onClose={() => {
            setIsAsking(false);
          }}
          open={isAsking && canClear}
          seen={drawn.seen}
        />
      )}
    </>
  );
};

/** That what a press needs did not come. */
export const NotLoaded = () => (
  <p className="text-sm">
    <Refusal>{NOT_LOADED}</Refusal>
  </p>
);
