import { Brand, Result } from "effect";

import { notATool } from "./tool-id.ts";

/**
 * The languages and tools devbox has a name and a tested version for. The order is the display order
 * and the order of tools.json. A machine takes any other tool of mise's registry too.
 */
export const TOOLS = [
  { id: "node", name: "Node.js", mise: "node@lts" },
  { id: "python", name: "Python", mise: "python@latest" },
  { id: "uv", name: "uv", mise: "uv@latest" },
  { id: "go", name: "Go", mise: "go@latest" },
  { id: "rust", name: "Rust", mise: "rust@latest" },
  { id: "deno", name: "Deno", mise: "deno@latest" },
  { id: "pnpm", name: "pnpm", mise: "pnpm@latest" },
  { id: "java", name: "Java", mise: "java@latest" },
  { id: "zig", name: "Zig", mise: "zig@latest" },
  {
    id: "terraform",
    name: "Terraform",
    mise: "terraform@latest",
  },
  { id: "kubectl", name: "kubectl", mise: "kubectl@latest" },
] as const;

export type ListedToolId = (typeof TOOLS)[number]["id"];

/** A tool outside `TOOLS`, by the name mise's registry has for it. Only `readTool` makes one. */
export type OtherToolId = Brand.Branded<string, "OtherToolId">;

const OtherToolId = Brand.nominal<OtherToolId>();

export type ToolId = ListedToolId | OtherToolId;

export const TOOL_IDS: readonly ListedToolId[] = TOOLS.map((tool) => tool.id);

const listed = (id: string) => TOOLS.find((tool) => tool.id === id);

export const isListedTool = (id: string): id is ListedToolId =>
  listed(id) !== undefined;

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
export const toolName = (id: ToolId) => listed(id)?.name ?? id;

/** What `mise use` installs, such as `node@lts`. */
export const toolSpec = (id: ToolId) => listed(id)?.mise ?? `${id}@latest`;
