/**
 * The few icons the app uses: simple 24 px strokes in the current text colour. Decorative only:
 * every icon sits next to words, so all are hidden from screen readers.
 */
import type { SVGProps } from 'react';

function Icon({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export const AlertIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M12 3.5 21.5 20h-19L12 3.5Z" />
    <path d="M12 10v4.5M12 17.25v.01" />
  </Icon>
);

/** A barbell seen end-on: today's session. */
export const TodayIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M2.5 12h19" />
    <rect x="5" y="7" width="3" height="10" rx="0.75" />
    <rect x="16" y="7" width="3" height="10" rx="0.75" />
  </Icon>
);

/** A grid of weeks and days: the plan. */
export const PlanIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <path d="M3.5 9.5h17M9.25 9.5v10M15 9.5v10" />
  </Icon>
);

export const ProgressIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M3.5 19.5h17" />
    <path d="m4.5 15 5-5 3.5 3 6.5-7" />
  </Icon>
);

/** A podium: the board. */
export const BoardIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M3.5 19.5h17M9 19.5V8.5h6v11M3.5 19.5v-6H9M15 13.5h5.5v6" />
  </Icon>
);

export const ReviewIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <rect x="5" y="4" width="14" height="16.5" rx="2" />
    <path d="M9 4V2.75h6V4M8.5 10h7M8.5 13.5h7M8.5 17h4" />
  </Icon>
);

export const MoreIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.75v2.5M12 18.75v2.5M2.75 12h2.5M18.75 12h2.5M5.5 5.5l1.75 1.75M16.75 16.75l1.75 1.75M5.5 18.5l1.75-1.75M16.75 7.25 18.5 5.5" />
  </Icon>
);

export const ChevronLeftIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="M14.5 6 8.5 12l6 6" />
  </Icon>
);

export const ChevronRightIcon = (p: SVGProps<SVGSVGElement>) => (
  <Icon {...p}>
    <path d="m9.5 6 6 6-6 6" />
  </Icon>
);
