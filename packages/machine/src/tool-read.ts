import { Brand, Result } from "effect";

import { notATool } from "./tool-id.ts";
import { isListedTool, listedTool } from "./tool-list.ts";
import type { ListedToolId } from "./tool-list.ts";

/** A tool outside `TOOLS`, by the name mise's registry has for it. Only `readTool` makes one. */
export type OtherToolId = Brand.Branded<string, "OtherToolId">;

const OtherToolId = Brand.nominal<OtherToolId>();

export type ToolId = ListedToolId | OtherToolId;

/** The tool a word from outside names, or why it names none, as `notATool` says it. */
export const readTool = (word: string) => {
  if (isListedTool(word)) {
    return Result.succeed<ToolId>(word);
  }

  const why = notATool(word);

  return why === undefined
    ? Result.succeed<ToolId>(OtherToolId(word))
    : Result.fail(why);
};

/** A tool outside `TOOLS` goes by its id, which mise's registry gives it. */
export const toolName = (id: ToolId) => listedTool(id)?.name ?? id;

/** What `mise use` installs, such as `node@lts`. */
export const toolSpec = (id: ToolId) => listedTool(id)?.mise ?? `${id}@latest`;
