/** Date wording shared by the Review screens (kept apart from components for fast refresh). */
const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** "Nov 16" for a plain YYYY-MM-DD. */
export const shortDay = (date: string) => SHORT.format(new Date(`${date}T12:00:00Z`));

/** "Nov 16 – Nov 22". */
export const periodText = (p: { from: string; to: string }) =>
  `${shortDay(p.from)} – ${shortDay(p.to)}`;

/** "Week of Nov 16". */
export const weekLabel = (monday: string) => `Week of ${shortDay(monday)}`;
