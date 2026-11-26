/**
 * The signed-in frame: athlete name tabs and More at the top, five tabs at the bottom (within
 * thumb reach), the current screen in between, in one 640 px column.
 */
import { Suspense } from 'react';
import { ScreenErrorBoundary } from './ScreenErrorBoundary';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useAthlete } from './athleteContext';
import { BoardIcon, MoreIcon, PlanIcon, ProgressIcon, ReviewIcon, TodayIcon } from './icons';

const TABS = [
  { to: '/today', label: 'Today', Icon: TodayIcon },
  { to: '/plan', label: 'Plan', Icon: PlanIcon },
  { to: '/progress', label: 'Progress', Icon: ProgressIcon },
  { to: '/board', label: 'Board', Icon: BoardIcon },
  { to: '/review', label: 'Review', Icon: ReviewIcon },
] as const;

/** Screens about everyone (Board, More) don't need the name tabs. */
const SHARED_SCREENS = ['/board', '/more'];

export function AthleteTabs() {
  const { athletes, selected, select } = useAthlete();
  if (athletes.length === 0) {
    return (
      <Link
        to="/more"
        className="py-3 font-semibold text-plate-blue underline-offset-4 hover:underline"
      >
        Add athletes in More
      </Link>
    );
  }
  return (
    <div role="group" aria-label="Athlete" className="flex min-w-0 gap-1 overflow-x-auto">
      {athletes.map((a) => {
        const active = a.id === selected?.id;
        return (
          <button
            key={a.id}
            type="button"
            aria-pressed={active}
            onClick={() => {
              select(a.id);
            }}
            className={`min-h-11 shrink-0 border-b-[3px] px-3 text-body ${
              active ? 'border-plate-red font-semibold text-iron' : 'border-transparent text-iron-2'
            }`}
          >
            {a.data.name}
          </button>
        );
      })}
    </div>
  );
}

export function AppShell() {
  const { pathname } = useLocation();
  const shared = SHARED_SCREENS.some((p) => pathname.startsWith(p));
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-10 border-b border-hairline bg-chalk pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex w-full max-w-160 items-center justify-between gap-2 px-4">
          {shared ? (
            <span className="scoreboard py-3 text-lead">Powerlifting</span>
          ) : (
            <AthleteTabs />
          )}
          <NavLink
            to="/more"
            className={({ isActive }) =>
              `flex min-h-11 shrink-0 items-center gap-1.5 px-2 ${isActive ? 'font-semibold text-iron' : 'text-iron-2'}`
            }
          >
            <MoreIcon className="size-5" />
            More
          </NavLink>
        </div>
      </header>

      <main className="flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
        <ScreenErrorBoundary resetKey={pathname}>
          <Suspense
            fallback={
              <p role="status" className="text-iron-2">
                Loading…
              </p>
            }
          >
            <Outlet />
          </Suspense>
        </ScreenErrorBoundary>
      </main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-hairline bg-surface pb-[env(safe-area-inset-bottom)]"
      >
        <ul className="mx-auto flex max-w-160">
          {TABS.map(({ to, label, Icon }) => (
            <li key={to} className="flex-1">
              <NavLink
                to={to}
                className={({ isActive }) =>
                  `flex min-h-14 flex-col items-center justify-center gap-0.5 text-small ${
                    isActive ? 'font-semibold text-iron' : 'text-iron-2'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={`size-6 ${isActive ? 'text-plate-red' : ''}`} />
                    {label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
