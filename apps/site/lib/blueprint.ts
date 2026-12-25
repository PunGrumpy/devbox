/** The command the hero's terminal types, as `docs/provision.md` gives it. */
export const APPLY = "devbox provision apply edge-7.json";

/** The blueprint in the hero: the one `docs/provision.md` starts from, without its keys and its hub's trust. */
export const BLUEPRINT = {
  name: "edge-7",
  provider: {
    kind: "hetzner",
    type: "cx23",
    location: "nbg1",
    image: "ubuntu-24.04",
  },
  user: "dev",
  packages: ["ripgrep", "tmux"],
  hub: { url: "https://hub.example.com" },
} as const;

/** What the command says once the machine is made. */
export const MADE = `made ${BLUEPRINT.name}, which joins ${BLUEPRINT.hub.url} once it has booted`;

type Piece = readonly [text: string, tone: "key" | "mark" | "value"];

/** One line of the file: how deep it is, and its pieces. */
export interface Line {
  readonly depth: 0 | 1 | 2;
  readonly pieces: readonly Piece[];
}

const TOKEN = /"[^"]*"(?=:)|"[^"]*"|[^"]+/gu;

const toneOf = (text: string, after: string) => {
  if (!text.startsWith('"')) {
    return "mark";
  }

  return after.startsWith(":") ? "key" : "value";
};

const piecesOf = (line: string) =>
  [...line.matchAll(TOKEN)].map(
    ({ 0: text, index }) =>
      [text, toneOf(text, line.slice(index + text.length))] as const
  );

const WRITTEN = [
  [0, "{"],
  [1, `"name": "${BLUEPRINT.name}",`],
  [1, '"provider": {'],
  [2, `"kind": "${BLUEPRINT.provider.kind}",`],
  [2, `"type": "${BLUEPRINT.provider.type}",`],
  [2, `"location": "${BLUEPRINT.provider.location}",`],
  [2, `"image": "${BLUEPRINT.provider.image}"`],
  [1, "},"],
  [1, `"user": "${BLUEPRINT.user}",`],
  [1, `"packages": ["${BLUEPRINT.packages.join('", "')}"],`],
  [1, '"hub": {'],
  [2, `"url": "${BLUEPRINT.hub.url}"`],
  [1, "}"],
  [0, "}"],
] as const;

/** The blueprint as the hero's file shows it, line by line. */
export const LINES = WRITTEN.map(([depth, text]) => ({
  depth,
  pieces: piecesOf(text),
})) satisfies readonly Line[];
