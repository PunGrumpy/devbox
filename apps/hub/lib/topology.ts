/** How a line on the map looks and what its legend calls it: a machine whose daemon answers. */
export const ANSWERING = {
  label: "Answering",
  color: "text-fg",
  dash: "none",
  branch: "after:border-solid",
};

/** One the hub only sees on the tailnet. */
export const DISCOVERED = {
  label: "Tailscale only",
  color: "text-muted",
  dash: "1 5",
  branch: "after:border-dotted",
};

/** One that sends the hub nothing. */
export const SILENT = {
  label: "Not reporting",
  color: "text-muted",
  dash: "5 5",
  branch: "after:border-dashed",
};

/** Every line, in the order the legend lists them. */
export const LEGEND = [ANSWERING, DISCOVERED, SILENT];
