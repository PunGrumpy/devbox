/**
 * Sources of agent skills that `npx skills` installs. One entry is one source, the unit a person
 * ticks, and names every skill it adds, so the same list adds them and takes them off. The order
 * is the display order and the order of skills.json.
 */
export const SKILLS = [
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
    repo: "https://github.com/PunGrumpy/agents.git",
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

export type SkillId = (typeof SKILLS)[number]["id"];

export const SKILL_IDS: readonly SkillId[] = SKILLS.map((skill) => skill.id);

const skillOf = (id: SkillId) => {
  const skill = SKILLS.find((candidate) => candidate.id === id);

  if (skill === undefined) {
    throw new Error(`devbox does not know the skill ${id}`);
  }

  return skill;
};

export const skillName = (id: SkillId) => skillOf(id).name;

/** What `npx skills` adds for one entry: its repo and the skills in it. */
export const skillSource = (id: SkillId) => {
  const { repo, skills } = skillOf(id);

  return { repo, skills };
};
