/**
 * Skills a hub could be asked for that are no ref. Some carry what a shell or ssh reads: a quote, a
 * space, `$`, a backtick, `;`, `|`, a newline, or a part that starts with `-`. The rest name no repo
 * GitHub has or no skill: `.`, `..`, a name ending in `.git`, a capital in the skill, two `@`, a
 * letter that only looks Latin, an empty part, and a name one character too long. The hub and the
 * spoke both refuse each one.
 */
export const REFUSED_SKILLS = [
  "acme/skills@it's",
  'acme/skills@"two"',
  "acme/sk ills",
  "acme/$(id)",
  "acme/skills@$HOME",
  "acme/`id`",
  "acme/skills;id",
  "acme/skills|id",
  "acme/skills\nid",
  "-acme/skills",
  "acme/-rf",
  "acme/--skill",
  "acme/skills@-rf",
  "--skill",
  "acme/.",
  "acme/..",
  "acme/skills.git",
  "acme/skills@Grilling",
  "acme/skills@one@two",
  "\u0430cme/skills",
  "acme/",
  "/skills",
  "acme/skills@",
  `acme/${"s".repeat(101)}`,
] as const;
