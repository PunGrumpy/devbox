import { markOf, monogramOf } from "@/lib/marks";

interface LogoProps {
  className?: string;
  id: string;
  name: string;
}

/**
 * An agent, app or tool's own mark, in the colour of the text beside it, or the first letter of
 * its name in a rounded square when the page has no mark for it. The letter is drawn by CSS, so
 * it stays out of the text a person copies or finds. The name beside it says what it is, so the
 * mark is hidden from screen readers.
 */
export const Logo = ({ className = "size-4", id, name }: LogoProps) => {
  const mark = markOf(id);

  if (mark === null) {
    return (
      <span
        aria-hidden="true"
        className={`@container grid shrink-0 place-items-center rounded-[28%] border border-current/45 ${className}`}
      >
        <span
          className="text-[60cqw] leading-none font-medium before:content-[attr(data-monogram)]"
          data-monogram={monogramOf(name)}
        />
      </span>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      fill="currentColor"
      viewBox={mark.viewBox}
    >
      <path d={mark.path} transform={mark.transform} />
    </svg>
  );
};
