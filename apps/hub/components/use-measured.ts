import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

const UNMEASURED = 640;

/** How wide `box` is in whole pixels, before the first paint and each time it changes. */
export const useMeasured = (box: RefObject<HTMLElement | null>) => {
  const [width, setWidth] = useState(UNMEASURED);

  useLayoutEffect(() => {
    const measure = () => {
      const wide = box.current?.clientWidth ?? 0;

      setWidth((before) => (wide > 0 ? wide : before));
    };

    measure();

    const observer = new ResizeObserver(measure);

    if (box.current !== null) {
      observer.observe(box.current);
    }

    return () => {
      observer.disconnect();
    };
  }, [box]);

  return width;
};
