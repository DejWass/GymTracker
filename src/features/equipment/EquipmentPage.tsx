import { ChevronLeft } from 'lucide-react';
import { Link } from 'react-router';
import { Screen } from '../../ui/Screen';
import { EquipmentList } from './EquipmentList';

export function EquipmentPage() {
  return (
    <Screen nav>
      <header className="pb-3">
        <Link to="/nastaveni" className="-ml-2 flex min-h-11 w-fit items-center gap-0.5 pr-2 text-sm text-zinc-300">
          <ChevronLeft aria-hidden className="size-5" />
          Nastavení
        </Link>
        <h1 className="text-2xl font-bold">Stroje</h1>
        <p className="text-sm text-zinc-400">
          Jeden seznam pro všechny. Oblíbené máš jen ty a nabízejí se první. Upravit nebo smazat jde stroj, který jsi přidal.
        </p>
      </header>
      <EquipmentList manage />
    </Screen>
  );
}
