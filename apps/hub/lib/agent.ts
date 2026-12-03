import type { AgentAction } from "@ui-sdk/react/agent";

const VIEWS = new Set(["segmented-control", "tabs"]);

const changesTheView = ({ action, component }: AgentAction) =>
  VIEWS.has(component) && action === "setValue";

const followsALink = ({ action, args, component }: AgentAction) =>
  component === "button" && action === "press" && args.length === 0;

/**
 * Whether a browser's agent may take a step. It may change what the page shows, a view, a grouping
 * or a tab, and press a ui-sdk Button with no text, which on the hub is always a link to a page. It
 * may not press a button by its text, which reaches the buttons inside a component, nor take a step
 * the page marked for a person. Nothing it may do sends a request that changes the hub or a machine.
 */
export const readOnly = (step: AgentAction) =>
  step.confirm === undefined && (changesTheView(step) || followsALink(step));

/**
 * Offers the page to the agent built into the browser, through WebMCP, until `signal` aborts. It
 * reads the page and changes what it shows, as `readOnly` allows. A browser without WebMCP loads
 * nothing.
 */
export const offerToAgents = async (signal: AbortSignal) => {
  if (!("modelContext" in document)) {
    return;
  }

  const { createAgent, registerTools } = await import("@ui-sdk/react/agent");

  if (signal.aborted) {
    return;
  }

  const stop = registerTools(createAgent({ allow: readOnly }), {
    allow: readOnly,
  });

  signal.addEventListener("abort", stop, { once: true });
};
