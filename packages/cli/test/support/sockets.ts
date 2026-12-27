import net from "node:net";

import { Effect, Exit, Schema, Scope } from "effect";

import { freePort, proxy } from "../../src/machine/proxy.ts";
import { poll } from "./run.ts";

/** One end of a connection: the bytes that came so far, and whether the other side ended or cut it. */
export interface End {
  readonly socket: net.Socket;
  readonly text: () => string;
  readonly over: () => boolean;
}

const watched = (socket: net.Socket) => {
  let text = "";
  let over = false;

  const ends = () => {
    over = true;
  };

  socket.on("data", (bytes) => {
    text += bytes.toString("latin1");
  });
  socket.on("end", ends);
  socket.on("close", ends);
  socket.on("error", ends);

  return { socket, text: () => text, over: () => over } satisfies End;
};

/** Whether `holds` comes true within a second. */
export const soon = async (holds: () => boolean) =>
  (await poll(() => (holds() ? true : undefined), 200, 5)) ?? false;

/** Dials `port` and sends `text`. The connection stays half open when the other side ends it. */
export const dial = (port: number, text: string) => {
  const socket = net.connect({ port, host: "127.0.0.1", allowHalfOpen: true });
  const end = watched(socket);
  socket.write(text, "latin1");

  return end;
};

const Listening = Schema.Struct({ port: Schema.Number });

/**
 * T3 Code as a bare socket server, so a test writes each byte it answers and says when. `asked`
 * gives the connection that carries the request for a path, and `die` ends it as a killed process
 * does, with every connection. Rejects when another process has the port `at`.
 */
export const bareT3 = async (at = 0) => {
  const ends: End[] = [];

  const server = net.createServer((socket) => {
    ends.push(watched(socket));
  });

  const { promise, reject, resolve } = Promise.withResolvers<number>();
  server.once("error", reject);
  server.listen(at, "127.0.0.1", () => {
    resolve(Schema.decodeUnknownSync(Listening)(server.address()).port);
  });
  const port = await promise;

  const asked = async (path: string) => {
    const end = await poll(
      () => ends.find((each) => each.text().includes(` ${path} `)),
      200,
      5
    );

    if (end === undefined) {
      throw new Error(`no request for ${path} came`);
    }

    return end;
  };

  const die = () => {
    server.close();

    for (const { socket } of ends) {
      socket.destroy();
    }
  };

  return { port, ends, asked, die };
};

const QUIET_FROM = 20_000;
const QUIET_PORTS = 12_000;

/**
 * `bareT3` on a port no system gives out on its own, so none of the connections of another process
 * lands on it while T3 Code is down.
 */
export const quietT3: (
  tries?: number
) => Promise<Awaited<ReturnType<typeof bareT3>>> = async (tries = 20) => {
  const port = QUIET_FROM + Math.floor(Math.random() * QUIET_PORTS);

  try {
    return await bareT3(port);
  } catch (error) {
    if (tries === 0) {
      throw error;
    }

    return await quietT3(tries - 1);
  }
};

/**
 * The real proxy in front of `upstream`, until `stop` ends. When another process took the port since
 * it was found free, it tries another one.
 */
export const proxyTo = async (upstream: number, publicUrl: string) => {
  const scope = await Effect.runPromise(Scope.make());

  const port = await Effect.runPromise(
    freePort.pipe(
      Effect.tap((free) =>
        proxy({ host: "127.0.0.1", port: free, upstream, publicUrl })
      ),
      Effect.retry({ times: 5 }),
      Scope.provide(scope)
    )
  );

  return {
    port,
    stop: async () => {
      await Effect.runPromise(Scope.close(scope, Exit.void));
    },
  };
};
