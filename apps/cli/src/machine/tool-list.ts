/** Languages and tools mise installs. The order is the display order and the order of tools.json. */
export const TOOLS = [
  { id: "node", name: "Node.js", mise: "node@lts", byDefault: false },
  { id: "python", name: "Python", mise: "python@latest", byDefault: false },
  { id: "uv", name: "uv", mise: "uv@latest", byDefault: false },
  { id: "go", name: "Go", mise: "go@latest", byDefault: true },
  { id: "rust", name: "Rust", mise: "rust@latest", byDefault: true },
  { id: "deno", name: "Deno", mise: "deno@latest", byDefault: false },
  { id: "pnpm", name: "pnpm", mise: "pnpm@latest", byDefault: false },
  { id: "java", name: "Java", mise: "java@latest", byDefault: false },
  { id: "zig", name: "Zig", mise: "zig@latest", byDefault: false },
  {
    id: "terraform",
    name: "Terraform",
    mise: "terraform@latest",
    byDefault: false,
  },
  { id: "kubectl", name: "kubectl", mise: "kubectl@latest", byDefault: false },
] as const;

export type ToolId = (typeof TOOLS)[number]["id"];

export const TOOL_IDS: readonly ToolId[] = TOOLS.map((tool) => tool.id);

const toolOf = (id: ToolId) => {
  const tool = TOOLS.find((candidate) => candidate.id === id);

  if (tool === undefined) {
    throw new Error(`devbox does not know the tool ${id}`);
  }

  return tool;
};

export const toolName = (id: ToolId) => toolOf(id).name;

/** What `mise use` installs, such as `node@lts`. */
export const toolSpec = (id: ToolId) => toolOf(id).mise;
