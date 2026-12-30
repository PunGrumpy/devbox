/** A grey block, for what is not text. `className` gives its size. */
export const Skeleton = ({ className }: { className: string }) => (
  <span className={`skeleton block shrink-0 ${className}`} />
);

/** A bar for text only the hub knows, on a line as tall as the text around it makes it. */
export const Word = ({ letters }: { letters: number }) => (
  <span
    className="flex h-lh max-w-full items-center"
    style={{ width: `${letters}ch` }}
  >
    <span className="skeleton h-2 w-full" />
  </span>
);
