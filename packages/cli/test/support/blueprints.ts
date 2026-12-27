import { Result, Schema } from "effect";

import { Blueprint } from "../../src/provision/blueprint.ts";

const read = Schema.decodeUnknownResult(Schema.fromJsonString(Blueprint), {
  onExcessProperty: "error",
});

/** Whether `devbox provision` takes `text` as a blueprint. */
export const isBlueprint = (text: string) => Result.isSuccess(read(text));
