import * as screen from "./screen";
import { followMoves, spotAt } from "./side";
import { endOpening } from "./unasked";

declare global {
  var bot: typeof screen & {
    readonly endOpening: typeof endOpening;
    readonly spotAt: typeof spotAt;
  };
}

followMoves();

globalThis.bot = { ...screen, endOpening, spotAt };
