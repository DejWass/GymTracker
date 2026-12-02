import { useState, type FormEvent } from 'react';
import { formatNumber } from '../../lib/numbers';
import { useAsync } from '../../lib/use-async';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Button, ErrorNote, Field } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { sessionHighlights } from './highlights';
import {
  createGroup, deleteGroup, getFeed, getProfile, issueInvite, listGroups, redeemInvite, removeMember, updateProfile,
  type Group,
} from './repository';

const dateFormat = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric' });
const small = 'min-h-11 rounded-lg border border-zinc-700 px-3 text-sm text-zinc-200 active:bg-zinc-800 disabled:opacity-40';

export function GroupsPage() {
  const userId = useUserId();
  const data = useAsync(userId, async () => {
    const [groups, profile, feed] = await Promise.all([listGroups(), getProfile(userId), getFeed(userId)]);
    return { groups, profile, feed };
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Shown immediately; the server's answer replaces it after the reload.
  const [shareChoice, setShareChoice] = useState<boolean | null>(null);

  /** Runs a change, then reloads everything from the server: the server is the only truth here. */
  async function act(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      data.reload();
    } catch (cause) {
      console.error(cause);
      setError(failure);
    }
    setBusy(false);
  }

  return (
    <Screen nav>
      <h1 className="pb-3 text-2xl font-bold">Skupina</h1>

      {data.status === 'loading' && (
        <p role="status" className="pt-8 text-center text-zinc-400">
          Načítám…
        </p>
      )}
      {data.status === 'error' && (
        <div className="space-y-3">
          <ErrorNote>Skupiny potřebují připojení k internetu.</ErrorNote>
          <Button variant="ghost" onClick={data.reload}>
            Zkusit znovu
          </Button>
        </div>
      )}

      {data.status === 'ready' && (
        <div className="space-y-2">
          <ErrorNote>{error}</ErrorNote>

          <section aria-labelledby="sharing-heading" className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
            <h2 id="sharing-heading" className="font-semibold">
              Sdílení
            </h2>
            <label className="flex min-h-12 items-center gap-3">
              <input
                type="checkbox"
                className="order-2 size-7 shrink-0 accent-emerald-500"
                checked={shareChoice ?? data.data.profile.shareProgress}
                disabled={busy}
                onChange={(e) => {
                  const share = e.target.checked;
                  setShareChoice(share);
                  void act(async () => {
                    try {
                      await updateProfile(userId, { shareProgress: share });
                    } catch (cause) {
                      setShareChoice(null);
                      throw cause;
                    }
                  }, 'Nastavení sdílení se nepovedlo uložit.');
                }}
              />
              <span className="flex-1 text-sm">Sdílet moje dokončené tréninky se členy mých skupin</span>
            </label>
            <p className="text-xs text-zinc-400">
              Výchozí stav je vypnuto. Po vypnutí ostatní tvoje tréninky hned přestanou vidět. Rozdělaný trénink nevidí nikdo nikdy.
            </p>
          </section>

          {data.data.groups.map((group) => (
            <GroupCard key={group.id} group={group} userId={userId} busy={busy} act={act} />
          ))}

          <JoinOrCreate userId={userId} hasGroup={data.data.groups.length > 0} busy={busy} act={act} setError={setError} reload={data.reload} />

          {data.data.groups.length > 0 && (
            <section aria-labelledby="feed-heading">
              <h2 id="feed-heading" className="pb-2 font-semibold">
                Tréninky ostatních
              </h2>
              {data.data.feed.length === 0 ? (
                <p className="rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-sm text-zinc-400">
                  Zatím tu nic není. Tréninky se objeví, až je někdo ze skupiny začne sdílet.
                </p>
              ) : (
                <ul aria-label="Tréninky ostatních" className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900">
                  {data.data.feed.map((item) => {
                    const highlights = sessionHighlights(item.sets);
                    return (
                      <li key={item.sessionId}>
                        <details>
                          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 active:bg-zinc-800 [&::-webkit-details-marker]:hidden">
                            <span>
                              <span className="font-medium">{item.memberName}</span>
                              <span className="block text-xs text-zinc-400">
                                Trénink {item.dayLabel} · {dateFormat.format(new Date(item.completedAt))}
                              </span>
                            </span>
                            <span className="shrink-0 text-sm text-zinc-300 tabular-nums">
                              {highlights.reduce((sum, h) => sum + h.sets, 0)} sérií
                            </span>
                          </summary>
                          <ul className="px-3 pb-3 text-sm">
                            {highlights.map((h) => (
                              <li key={h.exerciseName} className="flex justify-between gap-3 border-t border-zinc-800 py-1">
                                <span>{h.exerciseName}</span>
                                <span className="shrink-0 text-zinc-300 tabular-nums">
                                  {h.sets}× · nejvíc {h.weightKg === null ? '–' : formatNumber(h.weightKg)} × {h.reps ?? '–'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </Screen>
  );
}

type Act = (action: () => Promise<void>, failure: string) => Promise<void>;

function GroupCard({ group, userId, busy, act }: { group: Group; userId: string; busy: boolean; act: Act }) {
  const isOwner = group.ownerId === userId;
  const [invite, setInvite] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<'none' | 'delete' | 'leave'>('none');

  async function createInvite() {
    setInviteError(null);
    setCopied(false);
    try {
      setInvite(await issueInvite(group.id));
    } catch (cause) {
      console.error(cause);
      setInviteError('Pozvánku se nepodařilo vytvořit.');
    }
  }

  async function copy() {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
    } catch {
      setInviteError('Kopírování se nepovedlo. Označ kód a zkopíruj ho ručně.');
    }
  }

  return (
    <section aria-label={`Skupina ${group.name}`} className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
      <h2 className="font-semibold">{group.name}</h2>
      <ul aria-label="Členové" className="mt-1 divide-y divide-zinc-800">
        {group.members.map((member) => (
          <li key={member.id} className="flex min-h-12 items-center justify-between gap-3">
            <span className="text-sm">
              {member.displayName}
              {member.id === userId && <span className="text-zinc-400"> (ty)</span>}
              {member.owner && <span className="text-zinc-400"> · správce</span>}
            </span>
            {isOwner && !member.owner && (
              <button
                type="button"
                className={small}
                disabled={busy}
                aria-label={`Odebrat člena ${member.displayName}`}
                onClick={() => void act(() => removeMember(group.id, member.id), 'Člena se nepodařilo odebrat.')}
              >
                Odebrat
              </button>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-2 space-y-2">
        <ErrorNote>{inviteError}</ErrorNote>
        {isOwner && (
          <>
            <button type="button" className={`${small} w-full`} onClick={() => void createInvite()}>
              {invite ? 'Vytvořit další pozvánku' : 'Vytvořit pozvánku'}
            </button>
            {invite && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
                <p className="text-xs text-emerald-100">
                  Kód platí 7 dní a ukáže se jen teď. Pošli ho jen tomu, koho chceš ve skupině: kdo ho má, může se přidat.
                </p>
                <p data-testid="invite-code" className="mt-2 font-mono text-sm break-all select-all">
                  {invite}
                </p>
                <button type="button" className={`${small} mt-2 w-full`} onClick={() => void copy()}>
                  {copied ? 'Zkopírováno' : 'Kopírovat kód'}
                </button>
              </div>
            )}
          </>
        )}

        <button
          type="button"
          className="min-h-11 w-full text-sm text-zinc-400 underline"
          onClick={() => setConfirm(isOwner ? 'delete' : 'leave')}
        >
          {isOwner ? 'Smazat skupinu' : 'Opustit skupinu'}
        </button>
        {confirm !== 'none' && (
          <ConfirmDialog label={isOwner ? 'Smazat skupinu' : 'Opustit skupinu'} onCancel={() => setConfirm('none')}>
            <p>
              {isOwner
                ? 'Smazat skupinu pro všechny členy? Tréninky nikomu nezmizí, jen se přestanou sdílet.'
                : 'Opustit skupinu? Zpátky se dostaneš jen s novou pozvánkou.'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={() => setConfirm('none')}>
                Zpět
              </Button>
              <Button
                disabled={busy}
                className="bg-red-500 text-white active:bg-red-400"
                onClick={() =>
                  void act(
                    () => (isOwner ? deleteGroup(group.id) : removeMember(group.id, userId)),
                    isOwner ? 'Skupinu se nepodařilo smazat.' : 'Skupinu se nepodařilo opustit.',
                  )
                }
              >
                {isOwner ? 'Smazat' : 'Opustit'}
              </Button>
            </div>
          </ConfirmDialog>
        )}
      </div>
    </section>
  );
}

function JoinOrCreate(props: {
  userId: string;
  hasGroup: boolean;
  busy: boolean;
  act: Act;
  setError: (message: string | null) => void;
  reload: () => void;
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);

  async function join(event: FormEvent) {
    event.preventDefault();
    setJoining(true);
    props.setError(null);
    try {
      if (await redeemInvite(code)) {
        setCode('');
        props.reload();
      } else {
        props.setError('Kód je neplatný nebo vypršel. Po pěti neplatných pokusech je 15 minut pauza.');
      }
    } catch (cause) {
      console.error(cause);
      props.setError('Připojení ke skupině se nepovedlo. Zkus to znovu.');
    }
    setJoining(false);
  }

  function create(event: FormEvent) {
    event.preventDefault();
    void props.act(async () => {
      await createGroup(props.userId, name.trim());
      setName('');
    }, 'Skupinu se nepodařilo založit.');
  }

  const forms = (
    <div className="space-y-4">
      <form onSubmit={join} className="space-y-2">
        <Field
          id="invite-code"
          label="Připojit se kódem pozvánky"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <Button type="submit" variant={props.hasGroup ? 'ghost' : 'primary'} disabled={joining || code.trim().length === 0}>
          {joining ? 'Připojuji…' : 'Připojit se'}
        </Button>
      </form>
      <form onSubmit={create} className="space-y-2">
        <Field id="group-name" label="Založit novou skupinu" placeholder="Název skupiny" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" variant="ghost" disabled={props.busy || name.trim().length === 0}>
          Založit skupinu
        </Button>
      </form>
    </div>
  );

  // Already in a group: keep the forms out of the way so the feed stays close.
  return (
    <section aria-label="Přidat skupinu" className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
      {props.hasGroup ? (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm text-zinc-300">Přidat další skupinu</summary>
          <div className="pt-2">{forms}</div>
        </details>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="font-semibold">Zatím nejsi v žádné skupině.</p>
            <p className="text-sm text-zinc-400">Přidej se kódem od kamaráda, nebo založ vlastní a pozvi ostatní.</p>
          </div>
          {forms}
        </div>
      )}
    </section>
  );
}
