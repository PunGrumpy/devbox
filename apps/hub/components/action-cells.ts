import { ACTION } from "@/components/frame";

/** Where a row sets what can be done about it: after its words, or under them where it is narrow. */
export const ACT_CELL =
  "col-start-2 row-start-2 mt-2 flex self-center justify-self-start empty:hidden @lg:col-start-3 @lg:row-start-1 @lg:mt-0 @lg:ml-3";

const NOTE_CELL = "col-start-2 empty:hidden @lg:col-end-4 [&>*]:mt-2";

/**
 * Where a row sets what can be done about an item, how it draws that button, and where it sets how
 * that went.
 */
export interface ActionCells {
  readonly act: string;
  readonly button: string;
  readonly note: string;
}

/** The cells of a row that says how it stands. */
export const ROW_CELLS: ActionCells = {
  act: ACT_CELL,
  button: ACTION,
  note: NOTE_CELL,
};
