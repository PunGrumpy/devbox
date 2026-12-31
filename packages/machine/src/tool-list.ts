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

export const TOOL_IDS: readonly ListedToolId[] = TOOLS.map((tool) => tool.id);

/** What devbox has of a tool on its own list, or undefined for any other. */
export const listedTool = (id: string) => TOOLS.find((tool) => tool.id === id);

export const isListedTool = (id: string): id is ListedToolId =>
  listedTool(id) !== undefined;
