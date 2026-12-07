import { boxOf, markOf, monogramOf, WIDEST } from "@/lib/marks";

interface LogoProps {
  className?: string;
  /** True to draw a wide mark no wider than the box, as a round mark that clips it needs. */
  fit?: boolean;
  id: string;
  name: string;
  /** How many pixels square the box is that a mark is drawn in. */
  size: number;
  /**
   * True where marks stand in a column with names after them, so every name starts at the same
   * place: each mark then takes the width of the widest one, centred in it.
   */
  slot?: boolean;
}

const Mark = ({ fit = false, id, name, size }: Omit<LogoProps, "slot">) => {
  const mark = markOf(id);

  if (mark === null) {
    const letter = monogramOf(name);

    return (
      <span
        className="grid shrink-0 place-items-center rounded-(--radius-icon) border border-current/45 font-medium"
        style={{ fontSize: size * 0.6, height: size, width: size }}
      >
        <span
          className="leading-none tracking-[-0.02em] before:content-[attr(data-monogram)]"
          data-monogram={letter}
        />
      </span>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className="shrink-0"
      fill="currentColor"
      style={fit ? { height: size, width: size } : boxOf(mark.viewBox, size)}
      viewBox={mark.viewBox}
    >
      <path d={mark.path} fillRule={mark.fillRule} transform={mark.transform} />
    </svg>
  );
};

/**
 * An agent, app or tool's own mark, in the colour of the text beside it, or the first letter of
 * its name in a rounded square when the page has no mark for it. A wide mark is drawn wider than
 * the box, up to half again and more, so it reads at the smallest size the page draws it, unless
 * `fit` keeps it inside the box. The
 * letter is drawn by CSS, so it stays out of the text a person copies or finds. The name
 * beside it says what it is, so the mark is hidden from screen readers.
 */
export const Logo = ({
  className = "",
  fit = false,
  id,
  name,
  size,
  slot = false,
}: LogoProps) => (
  <span
    aria-hidden="true"
    className={`inline-flex shrink-0 items-center justify-center ${className}`}
    style={slot ? { width: size * WIDEST } : undefined}
  >
    <Mark fit={fit} id={id} name={name} size={size} />
  </span>
);
