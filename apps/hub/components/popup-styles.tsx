"use client";

import { Popover, PopoverContent } from "@ui-sdk/react/popover";
import { Tooltip, TooltipContent } from "@ui-sdk/react/tooltip";

/**
 * One popup of each kind the page uses, kept closed, so `@ui-sdk/core` writes the styles of them all
 * while the page is still small. It writes its sheet again for each new kind it meets, and Chrome
 * then styles and lays out the whole page again, which on a long list would hold up the first tip.
 */
export const PopupStyles = () => (
  <>
    <Popover open={false}>
      <PopoverContent />
    </Popover>
    <Tooltip open={false}>
      <TooltipContent />
    </Tooltip>
  </>
);
