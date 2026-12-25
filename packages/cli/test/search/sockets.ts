import { writeFileSync } from "node:fs";

interface FakeSocket {
  data: unknown;
  readonly write: (bytes: Uint8Array) => number;
  readonly end: () => void;
}

interface Handlers {
  readonly open?: (socket: FakeSocket) => void;
  readonly data?: (socket: FakeSocket, chunk: Buffer) => void;
  readonly drain?: (socket: FakeSocket) => void;
  readonly end?: (socket: FakeSocket) => void;
  readonly close?: (socket: FakeSocket) => void;
}

interface Asked {
  readonly unix?: string;
  readonly socket: Handlers;
}

interface Side {
  readonly socket: FakeSocket;
  readonly handlers: Handlers;
  readonly coming: Buffer[];
  waits: boolean;
  closed: boolean;
}

/** A connection to a made-up unix socket, the side that dialed first. */
export interface Connection {
  readonly id: number;
  readonly dialed: Side;
  readonly taken: Side;
}

/** What a test is told of each connection, before the side it reaches is. */
export interface Watching {
  readonly opened: (connection: Connection) => void;
  /** Bytes the side that listens is about to read. */
  readonly read: (connection: Connection, bytes: Buffer) => void;
  /** Bytes the side that listens has written. */
  readonly wrote: (connection: Connection, bytes: Buffer) => void;
  /** One side closed it. */
  readonly closed: (connection: Connection, by: "dialed" | "taken") => void;
}

const ROOM_BYTES = 8 * 1024;

const PIECES = 200;

const sizeOf = (buffers: readonly Buffer[]) =>
  buffers.reduce((sum, { length }) => sum + length, 0);

const close = (side: Side) => {
  if (!side.closed) {
    side.closed = true;
    side.coming.length = 0;
    side.handlers.close?.(side.socket);
  }
};

/**
 * A made-up unix socket at `path`, that carries bytes when it is told to, in pieces of the size it
 * is told, and takes part of a write once its buffer is full. Like Bun's, a side that ends is
 * closed at once and reads nothing more, and the other side reads what was on its way first.
 */
export const makeSocket = (path: string, watching: Watching) => {
  let connections: readonly Connection[] = [];
  let handlers: Handlers | null = null;
  let made = 0;

  const sideOf = (
    handling: Handlers,
    peer: () => Side,
    told: {
      readonly wrote?: (bytes: Buffer) => void;
      readonly closed: () => void;
    }
  ) => {
    const side: Side = {
      handlers: handling,
      coming: [],
      waits: false,
      closed: false,
      socket: {
        data: null,
        write: (bytes) => {
          if (side.closed || peer().closed) {
            return -1;
          }

          const { coming } = peer();
          const room = Math.max(ROOM_BYTES - sizeOf(coming), 0);
          const taken = Buffer.from(bytes.subarray(0, room));
          side.waits = taken.length < bytes.length;

          if (taken.length > 0) {
            coming.push(taken);
            told.wrote?.(taken);
          }

          return taken.length;
        },
        end: () => {
          if (!side.closed) {
            told.closed();
            close(side);
          }
        },
      },
    };

    return side;
  };

  const connect = (dialing: Handlers) => {
    const listening = handlers;

    if (listening === null) {
      throw new Error("Failed to connect");
    }

    made += 1;

    const connection: Connection = {
      id: made,
      dialed: sideOf(dialing, () => connection.taken, {
        closed: () => {
          watching.closed(connection, "dialed");
        },
      }),
      taken: sideOf(listening, () => connection.dialed, {
        wrote: (bytes) => {
          watching.wrote(connection, bytes);
        },
        closed: () => {
          watching.closed(connection, "taken");
        },
      }),
    };

    connections = [...connections, connection];
    watching.opened(connection);
    listening.open?.(connection.taken.socket);
    dialing.open?.(connection.dialed.socket);

    return connection;
  };

  const deliver = (
    connection: Connection,
    to: Side,
    from: Side,
    by: number
  ) => {
    const bytes = Buffer.concat(to.coming.splice(0));
    const size = Math.max(by, Math.ceil(bytes.length / PIECES));

    for (let at = 0; at < bytes.length && !to.closed; at += size) {
      const piece = Buffer.from(bytes.subarray(at, at + size));

      if (to === connection.taken) {
        watching.read(connection, piece);
      }

      to.handlers.data?.(to.socket, piece);
      piece.fill(0);
    }

    if (from.waits && !from.closed) {
      from.waits = false;
      from.handlers.drain?.(from.socket);
    }

    if (from.closed && !to.closed && to.coming.length === 0) {
      to.handlers.end?.(to.socket);
      close(to);
    }

    return bytes.length > 0;
  };

  return {
    connect,

    carry: (by: number) => {
      let carried = false;
      connections = connections.filter(
        ({ dialed, taken }) => !(dialed.closed && taken.closed)
      );

      for (const connection of connections) {
        const { dialed, taken } = connection;
        carried = deliver(connection, taken, dialed, by) || carried;
        carried = deliver(connection, dialed, taken, by) || carried;
      }

      return carried;
    },

    push: ({ dialed, taken }: Connection, bytes: Buffer) => {
      if (!dialed.closed && !taken.closed) {
        taken.coming.push(bytes);
      }
    },

    listen: (listening: Handlers) => {
      writeFileSync(path, "");
      handlers = listening;

      return {
        stop: () => {
          handlers = null;

          for (const { taken } of connections) {
            taken.socket.end();
          }
        },
      };
    },
  };
};

export type MadeSocket = ReturnType<typeof makeSocket>;

const made = new Map<string, Pick<MadeSocket, "connect" | "listen">>();
const { connect, listen } = Bun;

const socketAt = (path = "") => {
  const socket = made.get(path);

  if (socket === undefined) {
    throw new Error(`no made-up socket at ${path}`);
  }

  return socket;
};

/**
 * Has `Bun.listen` and `Bun.connect` find `socket` at `path`, until the function it gives is run,
 * and nothing else: they are Bun's own again once every made-up socket is gone.
 */
export const plugIn = (
  path: string,
  socket: Pick<MadeSocket, "connect" | "listen">
) => {
  made.set(path, socket);
  Object.assign(Bun, {
    listen: ({ unix, socket: handlers }: Asked) =>
      socketAt(unix).listen(handlers),
    connect: async ({ unix, socket: handlers }: Asked) =>
      await Promise.resolve(socketAt(unix).connect(handlers).dialed.socket),
  });

  return () => {
    made.delete(path);

    if (made.size === 0) {
      Object.assign(Bun, { connect, listen });
    }
  };
};
