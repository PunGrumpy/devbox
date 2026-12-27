import * as screen from "./screen";
import { endOpening } from "./unasked";

declare global {
  var bot: typeof screen & { readonly endOpening: typeof endOpening };
}

globalThis.bot = { ...screen, endOpening };
