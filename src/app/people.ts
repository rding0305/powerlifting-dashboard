/**
 * A person's chart colour, from their tab order (falling back to position), so archiving or
 * hiding someone never repaints the others. Only three series colours exist: a fourth person
 * shares one, so charts of everyone should stay at three people.
 */
export const personSlot = (order: number | undefined, index: number) =>
  (((order ?? index) % 3) + 1) as 1 | 2 | 3;
