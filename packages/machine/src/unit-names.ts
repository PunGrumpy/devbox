export const UNIT = "devbox.service";
export const BACKUP_SERVICE = "devbox-backup.service";
export const BACKUP_TIMER = "devbox-backup.timer";
export const HUB_UNIT = "devbox-hub.service";
export const SPOKE_UNIT = "devbox-spoke.service";

/** T3's own user unit. `t3 service install` writes and rewrites it, so devbox only adds a drop-in. */
export const T3_UNIT = "t3code.service";
