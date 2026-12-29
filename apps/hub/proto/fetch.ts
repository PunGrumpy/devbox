import fixture from "./fixture.json";

const ISO = /\b20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/gu;
const later = Date.now() - fixture.at;
const answers: Record<string, unknown> = JSON.parse(
  JSON.stringify(fixture.got).replaceAll(ISO, (at) => new Date(Date.parse(at) + later).toISOString())
);

/** A machine with little on it has few accounts too. */
const data = new URLSearchParams(location.search).get("data");
if (data === "none" || data === "few") {
  const { machines } = answers["/api/machines"] as { machines: { accounts: unknown[] }[] };
  machines[0]!.accounts = data === "none" ? [] : machines[0]!.accounts.slice(0, 1);
}

/** No request leaves the page: what the fake hub said once is what this one always says. */
window.fetch = (async (input: RequestInfo | URL) => {
  const { pathname } = new URL(String(input instanceof Request ? input.url : input), "http://hub.invalid");
  const said = answers[pathname.replace(/^\/[A-Z]:/u, "")];

  return said === undefined
    ? Response.json({ error: "Nothing answers in a prototype." }, { status: 503 })
    : Response.json(said);
}) as typeof fetch;
