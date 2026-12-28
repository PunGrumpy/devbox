import { z } from "zod";

import { isPublic } from "../../../../packages/daemon/src/connections/sockets.ts";

const asked = z.array(z.string()).parse(await Bun.stdin.json());

process.stdout.write(JSON.stringify(asked.map(isPublic)));
