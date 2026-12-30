import * as screen from "./screen";
import { followMoves, spotAt } from "./side";
import { endOpening, onDeed } from "./unasked";

declare global {
  var bot: typeof screen & {
    readonly endOpening: typeof endOpening;
    readonly onDeed: typeof onDeed;
    readonly spotAt: typeof spotAt;
  };
}

followMoves();

document.addEventListener(
  "securitypolicyviolation",
  ({ blockedURI, effectiveDirective }) => {
    console.error(`the policy stopped ${effectiveDirective} ${blockedURI}`);
  }
);

globalThis.bot = { ...screen, endOpening, onDeed, spotAt };
