import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';

// Requires the local Supabase stack (npm run db:start) and .env.local (npm run env:local).
async function signUp(page: Page): Promise<string> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  await page.goto('/#/registrace');
  await page.getByLabel('Jméno').fill('Lifter');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Zaregistrovat se' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');
  return email;
}

async function query<T extends pg.QueryResultRow>(sql: string, params: unknown[]): Promise<T[]> {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  try {
    return (await db.query<T>(sql, params)).rows;
  } finally {
    await db.end();
  }
}

const serverSessions = (email: string) =>
  query<{ revision: number; bodyweight: string | null; reps: number[] }>(
    `select s.revision::int as revision, s.bodyweight_kg as bodyweight,
            array(select ws.reps from public.workout_sets ws
                  where ws.session_id = s.id and ws.exercise_id = 'incline_db_press' order by ws.set_number) as reps
     from public.workout_sessions s join auth.users u on u.id = s.user_id where u.email = $1`,
    [email],
  );

test('history, progress, progression hint, edit, export and delete', async ({ page }) => {
  const email = await signUp(page);
  const sync = page.getByRole('region', { name: 'Synchronizace' });

  // All three prescribed sets at the top of the rep range (6–8) with RIR at the minimum (1).
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  await page.getByLabel('Tělesná váha v kg').fill('80');
  const press = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  await expect(press.getByTestId('suggestion')).toHaveCount(0);
  for (const n of [1, 2, 3]) {
    await press.getByLabel(`Váha, série ${n}`).fill('20');
    await press.getByLabel(`Opakování, série ${n}`).fill('8');
    await press.getByRole('group', { name: `RIR, série ${n}` }).getByRole('button', { name: '1' }).click();
    await press.getByRole('button', { name: `Hotovo, série ${n}` }).click();
  }
  // Pull-ups with added load: an estimate needs the bodyweight entered above.
  const pullUps = page.getByRole('region', { name: 'Pull-Ups' });
  await pullUps.getByTestId('exercise-toggle').click();
  await pullUps.getByLabel('Váha, série 1').fill('10');
  await pullUps.getByLabel('Opakování, série 1').fill('6');
  await pullUps.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await page.getByRole('button', { name: 'Dokončit trénink' }).click();
  await page.getByRole('button', { name: 'Přesto dokončit' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink B');
  await expect(sync).toHaveCount(0, { timeout: 15_000 });

  // History lists it.
  await page.getByRole('link', { name: 'Historie' }).click();
  const sessions = page.getByRole('list', { name: 'Tréninky' }).getByRole('listitem');
  await expect(sessions).toHaveCount(1);
  await expect(sessions.first()).toContainText('Trénink A');
  await expect(sessions.first()).toContainText('4 z 30 sérií');

  // Progress: weekly volume and best sets.
  await page.getByRole('link', { name: 'Progres' }).click();
  await expect(page.getByRole('row', { name: /^prsa/ })).toContainText('3');
  await expect(page.getByRole('row', { name: /^latissimy/ })).toContainText('1');
  const pressStats = page.getByRole('listitem').filter({ hasText: 'Low Incline Dumbbell Press' });
  await expect(pressStats).toContainText('nejlepší 20 × 8');
  await expect(pressStats).toContainText('odhad 1RM 25,3 kg'); // 20 × (1 + 8/30)
  await expect(page.getByRole('listitem').filter({ hasText: 'Pull-Ups' })).toContainText('odhad 1RM 108 kg'); // (80 + 10) × 1.2
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // The next workout carries the hint; the remembered bodyweight is prefilled.
  await page.getByRole('link', { name: 'Trénink' }).click();
  // The plan list shows last time's numbers for exercises that have any.
  await expect(page.getByTestId('last-time').first()).toHaveText('Minule 20 kg × 8 / 8 / 8');
  await page.getByRole('button', { name: 'Začít trénink B' }).click();
  await expect(press.getByTestId('suggestion')).toHaveText('Minule všechny série na horní hranici. Zkus přidat 2,5 kg.');
  await pullUps.getByTestId('exercise-toggle').click();
  await expect(pullUps.getByTestId('previous')).toBeVisible();
  await expect(pullUps.getByTestId('suggestion')).toHaveCount(0);
  await press.getByTestId('exercise-toggle').click();
  await expect(page.getByLabel('Tělesná váha v kg')).toHaveValue('80');
  await expect(press.getByLabel('Váha, série 1')).toHaveValue('');
  await page.getByRole('button', { name: 'Zahodit trénink' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zahodit' }).click();

  // Edit a set in history; the change reaches the server as revision 2.
  await page.getByRole('link', { name: 'Historie' }).click();
  await sessions.first().getByRole('link').click();
  await expect(page.getByRole('button', { name: 'Uložit změny' })).toBeDisabled();
  const editedPress = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  await editedPress.getByLabel('Opakování, série 3').fill('7');
  await page.getByRole('button', { name: 'Uložit změny' }).click();
  await expect(sessions).toHaveCount(1);
  await expect.poll(async () => (await serverSessions(email))[0]).toEqual({ revision: 2, bodyweight: '80.00', reps: [8, 8, 7] });
  await sessions.first().getByRole('link').click();
  await expect(editedPress.getByLabel('Opakování, série 3')).toHaveValue('7');
  await page.getByRole('link', { name: 'Historie' }).click();

  // Export contains the session.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Exportovat moje data/ }).click();
  const file = await (await download).path();
  const exported = JSON.parse(readFileSync(file, 'utf8'));
  expect(exported.sessions).toHaveLength(1);
  expect(exported.sessions[0].workout_sets).toHaveLength(30);
  expect(exported.profile.display_name).toBe('Lifter');
  expect(exported.plans[0].workout_plan_days).toHaveLength(3);

  // Delete: gone from history, from the server, and the rotation starts over.
  await sessions.first().getByRole('link').click();
  await page.getByRole('button', { name: 'Smazat trénink' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Smazat' }).click();
  await expect(page.getByText('Zatím žádný dokončený trénink.')).toBeVisible();
  await expect.poll(() => serverSessions(email)).toEqual([]);
  await page.getByRole('link', { name: 'Trénink' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');
  await expect(sync).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  await expect(press).not.toContainText('Minulý trénink');
});

test('a workout finished offline shows in history as pending and can be deleted before it is ever sent', async ({ page, context }) => {
  const email = await signUp(page);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  const press = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  await press.getByLabel('Váha, série 1').fill('20');
  await press.getByLabel('Opakování, série 1').fill('8');
  await press.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await page.getByRole('button', { name: 'Dokončit trénink' }).click();
  await page.getByRole('button', { name: 'Přesto dokončit' }).click();

  await page.getByRole('link', { name: 'Historie' }).click();
  await expect(page.getByText('Bez připojení: zobrazuji data uložená v telefonu.')).toBeVisible();
  const sessions = page.getByRole('list', { name: 'Tréninky' }).getByRole('listitem');
  await expect(sessions.first()).toContainText('čeká na odeslání');
  await page.getByRole('link', { name: 'Progres' }).click();
  await expect(page.getByRole('row', { name: /^prsa/ })).toContainText('1');

  await page.getByRole('link', { name: 'Historie' }).click();
  await sessions.first().getByRole('link').click();
  await expect(page.getByRole('status')).toContainText('čeká na odeslání');
  await expect(page.getByRole('button', { name: 'Uložit změny' })).toBeDisabled();
  await page.getByRole('button', { name: 'Smazat trénink' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Smazat' }).click();
  await expect(page.getByText('Zatím žádný dokončený trénink.')).toBeVisible();

  await context.setOffline(false);
  await page.getByRole('link', { name: 'Trénink' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');
  await expect(page.getByRole('region', { name: 'Synchronizace' })).toHaveCount(0, { timeout: 15_000 });
  expect(await serverSessions(email)).toEqual([]);
});
