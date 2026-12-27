import type { Machine } from "@/lib/machines";

const NO_DOCKER = /(?:^|;\s*)devbox-docker=none/u;
const NO_ENROLL = /(?:^|;\s*)devbox-enroll=none/u;

const says = (request: Request, cookie: RegExp) =>
  cookie.test(request.headers.get("cookie") ?? "");

/** Whether this hub makes codes. Set `devbox-enroll=none` as a cookie to look at one on a machine. */
export const enrolls = (request: Request) => !says(request, NO_ENROLL);

/** What a new server reports. Set `devbox-docker=none` as a cookie to have it come without Docker. */
export const arrivingHost = (request: Request, host: Machine["host"]) =>
  host === undefined || !says(request, NO_DOCKER)
    ? host
    : {
        ...host,
        services: host.services.filter(({ unit }) => unit !== "docker.service"),
      };
