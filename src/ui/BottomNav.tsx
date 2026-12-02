import { CalendarDays, History, Settings, TrendingUp, Users, type LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router';

const links: Array<{ to: string; label: string; icon: LucideIcon }> = [
  { to: '/', label: 'Trénink', icon: CalendarDays },
  { to: '/progres', label: 'Progres', icon: TrendingUp },
  { to: '/historie', label: 'Historie', icon: History },
  { to: '/skupina', label: 'Skupina', icon: Users },
  { to: '/nastaveni', label: 'Nastavení', icon: Settings },
];

/** Thumb-reach tab bar. Not shown during a workout, where the bottom belongs to the timer and Finish. */
export function BottomNav() {
  return (
    <nav aria-label="Hlavní" className="fixed inset-x-0 bottom-0 z-10 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur">
      <div className="mx-auto grid w-full max-w-md grid-cols-5 px-1 pb-[env(safe-area-inset-bottom)]">
        {links.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-zinc-500 aria-[current=page]:text-emerald-400"
          >
            <Icon aria-hidden className="size-5" />
            {label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
