import * as screen from "./screen";

declare global {
  var bot: typeof screen;
}

globalThis.bot = screen;
