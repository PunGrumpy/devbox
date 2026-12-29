"use client";

import { Later } from "@/components/later";
import { StorageSkeleton } from "@/components/skeleton-storage";
import type { storagePage } from "@/components/storage-code";
import { storagePart } from "@/components/storage-part";

/** Storage, once its own code is here. */
export const Storage = (
  props: Parameters<ReturnType<typeof storagePage>>[0]
) => (
  <Later
    coming={<StorageSkeleton />}
    name="Storage"
    part={storagePart}
    props={props}
  />
);
