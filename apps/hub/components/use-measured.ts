import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

const UNMEASURED = { tall: 900, width: 640 };

/** The size of `box` in whole pixels, before the first paint and each time it changes. */
export const useMeasured = (box: RefObject<HTMLElement | null>) => {
  const [size, setSize] = useState(UNMEASURED);

  useLayoutEffect(() => {
    const measure = () => {
      const { clientHeight: tall = 0, clientWidth: width = 0 } =
        box.current ?? {};

      if (width > 0) {
        setSize((before) =>
          before.tall === tall && before.width === width
            ? before
            : { tall, width }
        );
      }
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

  return size;
};
