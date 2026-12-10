export const UNIT = "devbox.service";
export const BACKUP_SERVICE = "devbox-backup.service";
export const BACKUP_TIMER = "devbox-backup.timer";
export const HUB_UNIT = "devbox-hub.service";
export const SPOKE_UNIT = "devbox-spoke.service";

/** T3's own user unit. `t3 service install` writes and rewrites it, so devbox only adds a drop-in. */
export const T3_UNIT = "t3code.service";

/** The system unit that runs `devboxd run` as root. */
export const DAEMON_UNIT = "devboxd.service";

/** The transient unit `devboxd` runs a hub's security updates in, so a second waits for the first. */
export const UPDATES_UNIT = "devbox-updates.service";

/** The unit that runs `devbox workspace`, the agent devboxd relays a hub's workspace requests to. */
export const WORKSPACE_UNIT = "devbox-workspace.service";
