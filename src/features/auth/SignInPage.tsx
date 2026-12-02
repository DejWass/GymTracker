import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { supabase } from '../../lib/supabase';
import { Button, ErrorNote, Field } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { authErrorMessage } from './errors';

export function SignInPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(authErrorMessage(error));
      setBusy(false);
    }
    // On success the auth listener swaps the routes; this component unmounts.
  }

  return (
    <Screen>
      <h1 className="pt-10 pb-6 text-2xl font-bold">Full Body Club</h1>
      <form onSubmit={submit} className="space-y-4" noValidate>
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
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" disabled={busy || !email || !password}>
          {busy ? 'Přihlašuji…' : 'Přihlásit se'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-zinc-400">
        Nemáš účet?{' '}
        <Link to="/registrace" className="font-semibold text-emerald-400 underline">
          Zaregistruj se
        </Link>
      </p>
      <p className="mt-3 text-center text-xs text-zinc-400">Zapomenuté heslo ti nastaví správce skupiny.</p>
    </Screen>
  );
}
