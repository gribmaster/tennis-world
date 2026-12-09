// Ported from the owner-provided SVG Repo exports (TASK_99) — path data copied verbatim,
// stripped of the XML prolog, comment, id/xml:space/xmlns:xlink, the <g> wrappers, the
// hard-coded fill, and the 800px size. Colour comes from `currentColor` so existing text
// colour classes keep working.

export interface LockIconProps {
  size?: number;
  className?: string;
}

export function LockClosedIcon({ size = 14, className }: LockIconProps) {
  return (
    <svg
      viewBox="0 0 512 512"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden
      focusable="false"
      className={className}
    >
      <path d="M409.6,204.8H384V128C384,57.421,326.579,0,256,0S128,57.421,128,128v76.8h-25.6c-14.14,0-25.6,11.46-25.6,25.6v256
        c0,14.14,11.46,25.6,25.6,25.6h307.2c14.14,0,25.6-11.46,25.6-25.6v-256C435.2,216.26,423.74,204.8,409.6,204.8z M153.6,128
        c0-56.559,45.841-102.4,102.4-102.4S358.4,71.441,358.4,128v76.8H153.6V128z M409.6,486.4H102.4v-256h307.2V486.4z" />
      <path d="M256,307.2c-21.171,0-38.4,17.229-38.4,38.4c0,16.666,10.735,30.737,25.6,36.045V422.4h25.6v-40.755
        c14.865-5.299,25.6-19.379,25.6-36.045C294.4,324.429,277.171,307.2,256,307.2z M256,358.4c-7.066,0-12.8-5.734-12.8-12.8
        c0-7.066,5.734-12.8,12.8-12.8c7.066,0,12.8,5.734,12.8,12.8C268.8,352.666,263.066,358.4,256,358.4z" />
    </svg>
  );
}

export function LockOpenIcon({ size = 14, className }: LockIconProps) {
  return (
    <svg
      viewBox="0 0 512 512"
      width={size}
      height={size}
      fill="currentColor"
      aria-hidden
      focusable="false"
      className={className}
    >
      <path d="M409.6,204.8h-256V128c0-56.559,45.841-102.4,102.4-102.4S358.4,71.441,358.4,128H384C384,57.421,326.579,0,256,0
        S128,57.421,128,128v76.8h-25.6c-14.14,0-25.6,11.46-25.6,25.6v256c0,14.14,11.46,25.6,25.6,25.6h307.2
        c14.14,0,25.6-11.46,25.6-25.6v-256C435.2,216.26,423.74,204.8,409.6,204.8z M409.6,486.4H102.4v-256h307.2V486.4z" />
      <path d="M256,307.2c-21.171,0-38.4,17.229-38.4,38.4c0,16.666,10.735,30.737,25.6,36.045V422.4h25.6v-40.755
        c14.865-5.299,25.6-19.379,25.6-36.045C294.4,324.429,277.171,307.2,256,307.2z M256,358.4c-7.066,0-12.8-5.734-12.8-12.8
        c0-7.066,5.734-12.8,12.8-12.8c7.066,0,12.8,5.734,12.8,12.8C268.8,352.666,263.066,358.4,256,358.4z" />
    </svg>
  );
}
