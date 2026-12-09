// Ported from the owner-provided icon downloads (TASK_99) — `d` data copied verbatim,
// stripped of the XML prolog, `xmlns`, the hard-coded `stroke="#383838"` and width/height.
// Colour comes from `currentColor` so existing text colour classes keep working.
// (An earlier, rejected pair of filled 512-viewBox icons was replaced by these stroke
// icons — do not resurrect the old `fill="currentColor"` version.)

export interface LockIconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export function LockClosedIcon({ size = 14, strokeWidth = 1.5, className }: LockIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      className={className}
    >
      <path d="M12 14V17M9 11V7C9 5.34315 10.3431 4 12 4C13.6569 4 15 5.34315 15 7V11M7 11H17C17.5523 11 18 11.4477 18 12V19C18 19.5523 17.5523 20 17 20H7C6.44772 20 6 19.5523 6 19V12C6 11.4477 6.44772 11 7 11Z" />
    </svg>
  );
}

export function LockOpenIcon({ size = 14, strokeWidth = 1.5, className }: LockIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      className={className}
    >
      <path d="M10 14V17M14 11V7C14 5.34315 15.3431 4 17 4C18.6569 4 20 5.34315 20 7V11M5 11H15C15.5523 11 16 11.4477 16 12V19C16 19.5523 15.5523 20 15 20H5C4.44772 20 4 19.5523 4 19V12C4 11.4477 4.44772 11 5 11Z" />
    </svg>
  );
}
