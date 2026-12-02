import { Dumbbell } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { supabase } from '../../lib/supabase';
import { Button, ErrorNote, Field } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { authErrorMessage } from './errors';

const MIN_PASSWORD = 8;

export function SignUpPage() {
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);

  const valid = displayName.trim().length > 0 && email.trim().length > 0 && password.length >= MIN_PASSWORD;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: displayName.trim() } },
    });
    if (error) {
      setError(authErrorMessage(error));
    } else if (!data.session) {
      // Only happens when the project requires e-mail confirmation.
      setNeedsConfirmation(true);
    }
    setBusy(false);
  }

  if (needsConfirmation) {
    return (
      <Screen>
        <h1 className="pt-10 pb-4 text-2xl font-bold">Skoro hotovo</h1>
        <p role="status" className="text-zinc-300">
          Poslali jsme ti potvrzovací e-mail. Po potvrzení se přihlas.
        </p>
        <Link to="/prihlaseni" className="mt-6 block text-center font-semibold text-emerald-400 underline">
          Zpět na přihlášení
        </Link>
      </Screen>
    );
  }

  return (
    <Screen>
      <div className="flex min-h-[calc(100dvh-4rem)] flex-col justify-center">
      <div className="pb-6">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-emerald-500/15">
          <Dumbbell aria-hidden className="size-7 text-emerald-400" />
        </span>
        <h1 className="pt-3 text-3xl font-bold">Nový účet</h1>
        <p className="text-sm text-zinc-400">Full Body Club</p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          id="displayName"
          label="Jméno"
          hint="Uvidí ho jen členové tvé skupiny."
          autoComplete="nickname"
          maxLength={80}
          required
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
        <Field
          id="email"
          label="E-mail"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          id="password"
          label="Heslo"
          hint={`Aspoň ${MIN_PASSWORD} znaků. Dobře si ho ulož, obnovu e-mailem aplikace nemá.`}
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" disabled={busy || !valid}>
          {busy ? 'Zakládám účet…' : 'Zaregistrovat se'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-zinc-400">
        Už účet máš?{' '}
        <Link to="/prihlaseni" className="font-semibold text-emerald-400 underline">
          Přihlas se
        </Link>
      </p>
      </div>
    </Screen>
  );
}
