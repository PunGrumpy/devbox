/**
 * Skills a hub could be asked for that carry something a shell or ssh reads: a quote, a space, `$`,
 * a backtick, `;`, `|`, a newline, or a leading `-`. The hub and the spoke both refuse each one.
 */
export const SHELL_SKILLS = [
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
  "acme/skills@-rf",
  "--skill",
] as const;
