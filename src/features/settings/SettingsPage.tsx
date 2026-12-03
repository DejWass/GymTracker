import { useState, type FormEvent } from 'react';
import { clearUserData } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';
import { useAsync } from '../../lib/use-async';
import { ChevronRight, LogOut } from 'lucide-react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Button, ErrorNote, Field } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { authErrorMessage } from '../auth/errors';
import { formatNumber, parseDecimal } from '../../lib/numbers';
import { getProfile, updateProfile } from '../groups/repository';
import { BODYWEIGHT_MAX, BODYWEIGHT_MIN, toBodyweight } from './bodyweight';
import { getMemberSettings, saveBodyweight } from './member-settings';
import { useOutbox } from '../sync/sync';
import { draftStore } from '../workout/draft-store';

const DELETE_WORD = 'SMAZAT';

export function SettingsPage() {
  const userId = useUserId();
  const profile = useAsync(userId, () => getProfile(userId));
  const draft = useAsync(userId, () => draftStore.get(userId));
  const outbox = useOutbox(userId);

  const [name, setName] = useState<string | null>(null);
  const [nameState, setNameState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const settings = useAsync(userId, () => getMemberSettings(userId));
  const [weight, setWeight] = useState<string | null>(null);
  const [weightState, setWeightState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteWord, setDeleteWord] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [password, setPassword] = useState('');
  const [passwordState, setPasswordState] = useState<{ status: 'idle' | 'saving' | 'saved' } | { status: 'error'; message: string }>({ status: 'idle' });

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordState({ status: 'saving' });
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setPasswordState({ status: 'error', message: authErrorMessage(error) });
      return;
    }
    setPassword('');
    setPasswordState({ status: 'saved' });
  }

  const currentName = name ?? (profile.status === 'ready' ? profile.data.displayName : '');
  const hasDraft = draft.status === 'ready' && draft.data !== null;
  const unsent = outbox.length + (hasDraft ? 1 : 0);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    setNameState('saving');
    try {
      await updateProfile(userId, { displayName: currentName.trim() });
      setNameState('saved');
    } catch (cause) {
      console.error(cause);
      setNameState('error');
    }
  }

  const savedWeight = settings.status === 'ready' ? settings.data.bodyweightKg : null;
  const currentWeight = weight ?? (savedWeight === null ? '' : formatNumber(savedWeight));
  // Empty clears it; anything else has to be a weight a person can have.
  const parsedWeight = currentWeight.trim() === '' ? null : toBodyweight(parseDecimal(currentWeight, BODYWEIGHT_MAX));
  const weightInvalid = currentWeight.trim() !== '' && parsedWeight === null;

  async function saveWeight(event: FormEvent) {
    event.preventDefault();
    if (weightInvalid) return;
    setWeightState('saving');
    try {
      await saveBodyweight(userId, parsedWeight);
      setWeightState('saved');
    } catch (cause) {
      console.error(cause);
      setWeightState('error');
    }
  }

  // Signing out wipes this user's data from the phone, so unsent work needs an explicit yes.
  async function signOut(confirmed: boolean) {
    if (unsent > 0 && !confirmed) {
      setConfirmSignOut(true);
      return;
    }
    const { error } = await supabase.auth.signOut();
    if (error) {
      setSignOutError('Odhlášení se nepovedlo. Zkus to znovu.');
      return;
    }
    await clearUserData(userId);
  }

  async function deleteAccount() {
    setDeleting(true);
    setDeleteError(null);
    const { error } = await supabase.rpc('delete_my_account');
    if (error) {
      console.error(error);
      setDeleteError('Účet se nepodařilo smazat. Potřebuje připojení k internetu.');
      setDeleting(false);
      return;
    }
    // The account no longer exists on the server: only the local session and data are left to remove.
    await clearUserData(userId);
    await supabase.auth.signOut({ scope: 'local' });
  }

  return (
    <Screen nav>
      <h1 className="pb-3 text-2xl font-bold">Nastavení</h1>

      <div className="space-y-2">
        <form onSubmit={saveName} className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900 p-3">
          <Field
            id="display-name"
            label="Jméno"
            hint="Uvidí ho jen členové tvých skupin."
            maxLength={80}
            disabled={profile.status !== 'ready'}
            value={currentName}
            onChange={(e) => {
              setName(e.target.value);
              setNameState('idle');
            }}
          />
          {profile.status === 'error' && <ErrorNote>Profil se nepodařilo načíst. Potřebuje připojení.</ErrorNote>}
          {nameState === 'error' && <ErrorNote>Jméno se nepodařilo uložit.</ErrorNote>}
          <Button
            type="submit"
            variant="ghost"
            className="ml-auto block w-auto! min-h-11!"
            disabled={profile.status !== 'ready' || nameState === 'saving' || currentName.trim().length === 0 || name === null}
          >
            {nameState === 'saved' ? 'Uloženo' : 'Uložit jméno'}
          </Button>
        </form>

        <form onSubmit={saveWeight} className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900 p-3">
          <Field
            id="bodyweight"
            label="Tělesná váha v kg"
            hint="Předvyplní se do každého tréninku, kde ji jde pro ten den přepsat. Slouží k odhadu síly u shybů. Vidíš ji jen ty."
            inputMode="decimal"
            autoComplete="off"
            maxLength={6}
            aria-invalid={weightInvalid}
            disabled={settings.status !== 'ready'}
            value={currentWeight}
            onChange={(e) => {
              setWeight(e.target.value);
              setWeightState('idle');
            }}
          />
          {settings.status === 'error' && <ErrorNote>Váhu se nepodařilo načíst. Potřebuje připojení.</ErrorNote>}
          {weightInvalid && <ErrorNote>{`Zadej váhu mezi ${BODYWEIGHT_MIN} a ${BODYWEIGHT_MAX} kg, nebo pole nech prázdné.`}</ErrorNote>}
          {weightState === 'error' && <ErrorNote>Váhu se nepodařilo uložit. Potřebuje připojení.</ErrorNote>}
          <Button
            type="submit"
            variant="ghost"
            className="ml-auto block w-auto! min-h-11!"
            disabled={settings.status !== 'ready' || weightState === 'saving' || weightInvalid || weight === null}
          >
            {weightState === 'saved' ? 'Uloženo' : 'Uložit váhu'}
          </Button>
        </form>

        <form onSubmit={changePassword} className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900 p-3">
          <Field
            id="new-password"
            label="Nové heslo"
            hint="Aspoň 8 znaků. Obnovu e-mailem aplikace nemá; zapomenuté heslo nastaví správce."
            type="password"
            autoComplete="new-password"
            minLength={8}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setPasswordState({ status: 'idle' });
            }}
          />
          {passwordState.status === 'error' && <ErrorNote>{passwordState.message}</ErrorNote>}
          {passwordState.status === 'saved' && (
            <p role="status" className="text-sm text-emerald-300">
              Heslo je změněné.
            </p>
          )}
          <Button type="submit" variant="ghost" className="ml-auto block w-auto! min-h-11!" disabled={passwordState.status === 'saving' || password.length < 8}>
            Změnit heslo
          </Button>
        </form>

        <Link
          to="/cviky"
          className="flex min-h-14 items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900 px-3 active:bg-zinc-800"
        >
          <span className="flex-1">
            <span className="block font-semibold">Cviky</span>
            <span className="block text-xs text-zinc-400">Katalog, vlastní cviky, stroje k cvikům</span>
          </span>
          <ChevronRight aria-hidden className="size-5 text-zinc-600" />
        </Link>

        <Link
          to="/stroje"
          className="flex min-h-14 items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900 px-3 active:bg-zinc-800"
        >
          <span className="flex-1">
            <span className="block font-semibold">Stroje</span>
            <span className="block text-xs text-zinc-400">Společný seznam, tvoje oblíbené</span>
          </span>
          <ChevronRight aria-hidden className="size-5 text-zinc-600" />
        </Link>

        <section aria-label="Odhlášení" className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900 p-3">
          <ErrorNote>{signOutError}</ErrorNote>
          <Button variant="ghost" onClick={() => void signOut(false)} className="flex items-center justify-center gap-2">
            <LogOut aria-hidden className="size-5" />
            Odhlásit se
          </Button>
          {confirmSignOut && (
            <ConfirmDialog label="Odhlásit" onCancel={() => setConfirmSignOut(false)}>
              <p>
                V telefonu jsou data, která ještě nejsou na serveru
                {hasDraft && outbox.length > 0 ? ' (rozdělaný trénink a neodeslané změny)' : hasDraft ? ' (rozdělaný trénink)' : ' (neodeslané změny)'}
                . Odhlášením se z telefonu nenávratně smažou.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" onClick={() => setConfirmSignOut(false)}>
                  Zpět
                </Button>
                <Button onClick={() => void signOut(true)} className="bg-red-500 text-white active:bg-red-400">
                  Přesto odhlásit
                </Button>
              </div>
            </ConfirmDialog>
          )}
          <p className="text-xs text-zinc-400">Odhlášení smaže z tohoto telefonu uložená data aplikace. Na serveru zůstanou.</p>
        </section>

        <section aria-label="Smazání účtu" className="mt-10! space-y-2 rounded-xl border border-red-500/30 p-3">
          <h2 className="font-semibold text-red-200">Smazat účet</h2>
          <p className="text-sm text-zinc-400">
            Smaže účet, plán, všechny tréninky a členství ve skupinách. Skupiny, které spravuješ, zaniknou. Nejde to vrátit.
            Předtím si můžeš data stáhnout v Historii.
          </p>
          <ErrorNote>{deleteError}</ErrorNote>
          {deleteOpen ? (
            <div className="space-y-2">
              <Field
                id="delete-word"
                label={`Pro potvrzení napiš ${DELETE_WORD}`}
                autoComplete="off"
                autoCapitalize="characters"
                value={deleteWord}
                onChange={(e) => setDeleteWord(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setDeleteOpen(false);
                    setDeleteWord('');
                  }}
                >
                  Zpět
                </Button>
                <Button
                  disabled={deleting || deleteWord.trim() !== DELETE_WORD}
                  onClick={() => void deleteAccount()}
                  className="bg-red-500 text-white active:bg-red-400 disabled:bg-zinc-700 disabled:text-zinc-400"
                >
                  {deleting ? 'Mažu…' : 'Smazat účet navždy'}
                </Button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setDeleteOpen(true)} className="min-h-12 w-full text-sm text-red-300 underline">
              Chci smazat účet
            </button>
          )}
        </section>
      </div>
    </Screen>
  );
}
