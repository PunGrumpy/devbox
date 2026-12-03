"use client";

import { Button } from "@ui-sdk/react/button";
import { mergeProps } from "@ui-sdk/react/primitive";
import type { ComponentProps } from "react";

/**
 * A link to a page of the hub. It is ui-sdk's Button drawn as a link, so an agent reading the page
 * finds it, with the text of the row it sits in, and can follow it. The link keeps no button type.
 */
export const PageLink = ({ children, ...props }: ComponentProps<"a">) => (
  <Button
    render={({ children: content, ...own }) => (
      <a {...mergeProps(own, props)} type={undefined}>
        {content}
      </a>
    )}
  >
    {children}
  </Button>
);
