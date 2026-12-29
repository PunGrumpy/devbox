"use client";

import { ClearButton } from "@/components/clear-button";
import { Section } from "@/components/frame";
import { Later } from "@/components/later";
import type { MachineRoomProps } from "@/components/machine-room";
import { Skeleton } from "@/components/skeleton-parts";
import { roomPart } from "@/components/storage-part";
import { useRoom } from "@/components/use-room";

/** What can come back on one machine, on its own page, and the way to all of it. */
export const MachineStorage = (
  props: Omit<MachineRoomProps, "ClearButton" | "room">
) => {
  const { machine, now } = props;
  const room = useRoom(machine, now);

  return room.kind === "without" ? null : (
    <Later
      coming={
        <Section title="Storage">
          <Skeleton
            className={`w-full ${machine.vitals === undefined ? "h-13 sm:h-9" : "h-26 sm:h-22"}`}
          />
        </Section>
      }
      name="Storage"
      part={roomPart}
      props={{ ...props, ClearButton, room }}
    />
  );
};
