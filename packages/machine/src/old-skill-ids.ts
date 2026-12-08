/**
 * The ids `--skills` took before it took refs, each with the skills it meant: one `repo@skill` ref
 * per skill listed, never the whole repo. A command line, a file an older devbox saved, and an
 * older hub still name skills this way, so the table only translates. `name` is what the hub page
 * calls each one; page-recipe.test.ts keeps the page's copy equal to this.
 */
export const OLD_SKILL_IDS = [
  {
    id: "grilling",
    name: "Grilling",
    repo: "mattpocock/skills",
    skills: ["grilling"],
  },
  {
    id: "writing-guidelines",
    name: "Writing Guidelines",
    repo: "vercel-labs/agent-skills",
    skills: ["writing-guidelines"],
  },
  {
    id: "improve",
    name: "Improve",
    repo: "shadcn/improve",
    skills: ["improve"],
  },
  {
    id: "turborepo",
    name: "Turborepo",
    repo: "vercel/turborepo",
    skills: ["turborepo"],
  },
  {
    id: "react-doctor",
    name: "React Doctor",
    repo: "millionco/react-doctor",
    skills: [
      "react-doctor",
      "improve-react",
      "improve-threejs",
      "performance",
      "deslop",
    ],
  },
  {
    id: "tstack",
    name: "tstack",
    repo: "t3dotgg/tstack",
    skills: [
      "babysit-pr",
      "catch-up",
      "council",
      "file-pr",
      "full-send",
      "full-stop",
      "leaving-pr-comments",
      "modernize",
      "sol-loop",
      "takeover",
    ],
  },
  {
    id: "rauchg",
    name: "UI Recording Timeline",
    repo: "rauchg/skills",
    skills: ["ui-recording-timeline"],
  },
  {
    id: "emil",
    name: "Emil Kowalski",
    repo: "emilkowalski/skills",
    skills: ["emil-design-eng", "review-animations"],
  },
  {
    id: "benjitaylor",
    name: "Stageshow",
    repo: "benjitaylor/skills",
    skills: ["stageshow"],
  },
  {
    id: "craft",
    name: "Craft",
    repo: "gustavo-fior/craft",
    skills: ["craft-design-engineering"],
  },
  {
    id: "pungrumpy",
    name: "PunGrumpy",
    repo: "PunGrumpy/agents",
    skills: [
      "cli-builder",
      "dx-design",
      "rust-best-practices",
      "style-transfer",
      "system-design",
      "testing-patterns",
    ],
  },
] as const;

export type OldSkillId = (typeof OLD_SKILL_IDS)[number]["id"];
