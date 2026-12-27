import { leastFor as hubLeast } from "../../../../packages/cli/src/hub/roles.ts";
import { leastFor as pageLeast } from "../../lib/roles.ts";

const asked = await Bun.stdin.json();

const said = (least, { ask, fields }) => {
  try {
    return least(ask, fields);
  } catch {
    return null;
  }
};

process.stdout.write(
  JSON.stringify(
    asked.map((each) => ({
      hub: said(hubLeast, each),
      page: said(pageLeast, each),
    }))
  )
);
