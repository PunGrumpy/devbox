import { Effect, Stdio, Stream } from "effect";

/** What was piped in, without the space around it and cut soon after `most` characters. */
export const pipedIn = (most: number) =>
  Effect.gen(function* () {
    const stdio = yield* Stdio.Stdio;
    const decoder = new TextDecoder();

    const text = yield* Stream.runFold(
      stdio.stdin,
      () => "",
      (read, chunk: Uint8Array) =>
        read.length > most
          ? read
          : read + decoder.decode(chunk, { stream: true })
    ).pipe(Effect.orElseSucceed(() => ""));

    return text.trim();
  });
