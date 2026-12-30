/** Languages and tools mise installs. The order is the display order and the order of tools.json. */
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
