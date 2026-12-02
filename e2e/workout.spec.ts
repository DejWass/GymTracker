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

/** What actually reached the server for this user. Read with a superuser connection, for assertions only. */
async function serverState(email: string) {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  try {
    const { rows } = await db.query(
      `select s.day_label, s.revision::int as revision, s.completed_at is not null as completed,
              (select count(*)::int from public.workout_sets ws where ws.session_id = s.id) as sets,
              (select count(*)::int from public.workout_sets ws where ws.session_id = s.id and ws.completed) as done
       from public.workout_sessions s join auth.users u on u.id = s.user_id
       where u.email = $1 order by s.started_at`,
      [email],
    );
    return rows;
  } finally {
    await db.end();
  }
}

async function logFirstPressSet(page: Page, weight: string) {
  const press = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  await press.getByLabel('Váha, série 1').fill(weight);
  await press.getByLabel('Opakování, série 1').fill('8');
  await press.getByRole('button', { name: 'Hotovo, série 1' }).click();
}

async function finish(page: Page) {
  await page.getByRole('button', { name: 'Dokončit trénink' }).click();
  await page.getByRole('button', { name: 'Přesto dokončit' }).click();
}

test('log a workout, survive a reload, finish, and see previous values next time', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  await expect(page.getByRole('heading', { name: 'Trénink A' })).toBeVisible();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 0 z 30 sérií');
  await expect(page.getByRole('button', { name: 'Dokončit trénink' })).toBeDisabled();

  // First set: nothing to adopt, so it cannot be completed until filled in.
  const press = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  const pressDone = press.getByRole('button', { name: 'Hotovo, série 1' });
  await expect(pressDone).toBeDisabled();
  await press.getByLabel('Váha, série 1').fill('22,5');
  await press.getByLabel('Opakování, série 1').fill('8');
  await press.getByLabel('RIR, série 1').selectOption('2');
  await pressDone.click();
  await expect(pressDone).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 1 z 30 sérií');
  await expect(page.getByTestId('rest-left')).toHaveText(/^(3:00|2:5\d)$/);

  // Invalid input is flagged and not stored.
  await press.getByLabel('Opakování, série 2').fill('900');
  await expect(press.getByLabel('Opakování, série 2')).toHaveAttribute('aria-invalid', 'true');
  await press.getByLabel('Opakování, série 2').fill('');
  // "I do not know" is a value of its own, and the machine can be changed.
  await press.getByLabel('RIR, série 2').selectOption('?');
  const row = page.getByRole('region', { name: 'Wide Grip Seated Cable Row' });
  await expect(row.getByLabel('Stroj')).toHaveValue('Kladka');
  await row.getByLabel('Stroj').selectOption('Hammer Strength');

  // Draft and timer survive a reload.
  await expect(page.getByTestId('progress')).toHaveAttribute('data-saved', 'true');
  await page.reload();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 1 z 30 sérií');
  await expect(press.getByLabel('Váha, série 1')).toHaveValue('22,5');
  await expect(press.getByLabel('RIR, série 2')).toHaveValue('?');
  await expect(row.getByLabel('Stroj')).toHaveValue('Hammer Strength');
  await expect(page.getByTestId('rest-left')).toHaveText(/^2:[45]\d$/);
  await page.getByRole('button', { name: '+30 s' }).click();
  await expect(page.getByTestId('rest-left')).toHaveText(/^3:[12]\d$/);
  await page.getByRole('timer').getByRole('button', { name: 'Přeskočit' }).click();
  await expect(page.getByRole('timer')).toHaveCount(0);

  // Superset: no rest after the first exercise, rest after the second.
  const raise = page.getByRole('region', { name: 'Incline Lateral Raise' });
  await raise.getByLabel('Váha, série 1').fill('8');
  await raise.getByLabel('Opakování, série 1').fill('15');
  await raise.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await expect(page.getByRole('timer')).toHaveCount(0);
  const fly = page.getByRole('region', { name: 'Chest Supported Rear Delt Fly' });
  await fly.getByLabel('Váha, série 1').fill('6');
  await fly.getByLabel('Opakování, série 1').fill('15');
  await fly.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await expect(page.getByTestId('rest-left')).toHaveText(/^(2:00|1:5\d)$/);

  // Skip, substitute, add and remove sets.
  await page.getByRole('button', { name: 'Přeskočit cvik Hack Squat' }).click();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 3 z 27 sérií');
  await page.getByRole('button', { name: 'Nahradit cvik Pull-Ups' }).click();
  await page.getByLabel('Náhrada za Pull-Ups').selectOption({ label: 'Lat Pulldown' });
  await expect(page.getByRole('region', { name: 'Lat Pulldown' })).toContainText('náhrada');
  await expect(page.getByRole('region', { name: 'Pull-Ups' })).toHaveCount(0);
  await press.getByRole('button', { name: 'Série', exact: true }).first().click();
  await press.getByRole('button', { name: /Přidat zahřívací sérii/ }).click();
  await expect(press.getByTestId('set-row')).toHaveCount(5);
  await expect(press.getByLabel('Váha, zahřívací série')).toBeVisible();
  await press.getByRole('button', { name: /Odebrat poslední sérii/ }).click();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 3 z 28 sérií');
  // A warm-up set can be removed again on its own.
  await press.getByRole('button', { name: /Odebrat zahřívací sérii/ }).click();
  await expect(press.getByTestId('set-row')).toHaveCount(3);
  await expect(press.getByRole('button', { name: /Odebrat zahřívací sérii/ })).toBeDisabled();
  await expect(press.getByTestId('exercise-progress')).toHaveText('1/3 sérií');

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Finish with open sets: asks first, then saves and returns to the dashboard.
  await page.getByRole('button', { name: 'Dokončit trénink' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Zbývá 24 nedokončených sérií');
  await page.getByRole('button', { name: 'Přesto dokončit' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink B');
  await expect(page.getByText(/Naposledy: trénink A/)).toBeVisible();

  // Next workout offers the previous values and adopts them on a single tap.
  await page.getByRole('button', { name: 'Začít trénink B' }).click();
  await expect(press).toContainText('Minulý trénink22,5 kg × 8');
  await expect(press.getByLabel('Váha, série 1')).toHaveAttribute('placeholder', '22,5');
  await press.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await expect(press.getByLabel('Váha, série 1')).toHaveValue('22,5');
  await expect(press.getByLabel('Opakování, série 1')).toHaveValue('8');
  // Skipped exercise left no previous values behind.
  await expect(page.getByRole('region', { name: 'Hack Squat' })).not.toContainText('Minulý trénink');

  // Dashboard offers to resume; discarding needs a confirmation.
  await page.getByRole('button', { name: 'Přehled' }).click();
  await page.getByRole('button', { name: /Pokračovat v tréninku B \(1 z 27 sérií\)/ }).click();
  await page.getByRole('button', { name: 'Zahodit trénink' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zahodit' }).click();
  await expect(page.getByRole('button', { name: 'Začít trénink B' })).toBeVisible();
});

test('workouts logged offline sync once after reconnecting, without duplicates', async ({ page, context }) => {
  const email = await signUp(page);
  const sync = page.getByRole('region', { name: 'Synchronizace' });

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  await logFirstPressSet(page, '20');
  await finish(page);

  // Dashboard works from the phone: plan, rotation and the pending notice.
  await expect(page.getByTestId('next-day')).toHaveText('Trénink B');
  await expect(page.getByText(/Naposledy: trénink A/)).toBeVisible();
  await expect(sync).toContainText('Čeká na odeslání: 1');

  // The next workout already knows the values from the unsent one.
  await page.getByRole('button', { name: 'Začít trénink B' }).click();
  const press = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  await expect(press).toContainText('Minulý trénink20 kg × 8');
  await press.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await finish(page);
  await expect(page.getByTestId('next-day')).toHaveText('Trénink C');
  await expect(sync).toContainText('Čeká na odeslání: 2');
  await page.getByRole('button', { name: 'Odeslat teď' }).click();
  await expect(sync).toContainText('Čeká na odeslání: 2');
  expect(await serverState(email)).toEqual([]);

  await context.setOffline(false);
  await expect(sync).toHaveCount(0, { timeout: 15_000 });
  expect(await serverState(email)).toEqual([
    { day_label: 'A', revision: 1, completed: true, sets: 30, done: 1 },
    { day_label: 'B', revision: 1, completed: true, sets: 27, done: 1 },
  ]);

  await page.reload();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink C');
  await expect(sync).toHaveCount(0);
  expect(await serverState(email)).toHaveLength(2);
});

test('a save that keeps failing stays queued across reloads and is sent exactly once', async ({ page, context }) => {
  const email = await signUp(page);
  const sync = page.getByRole('region', { name: 'Synchronizace' });
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  await logFirstPressSet(page, '20');

  // The request reaches the server but the reply is lost: the retry must not create a duplicate.
  let lostReplies = 0;
  await context.route('**/rest/v1/rpc/save_session', async (route) => {
    lostReplies++;
    await route.fetch();
    await route.fulfill({ status: 503, body: '' });
  });
  await finish(page);
  await expect(sync).toContainText('Čeká na odeslání: 1');
  await expect.poll(() => lostReplies).toBeGreaterThan(0);

  await page.reload();
  await expect(sync).toContainText('Čeká na odeslání: 1');

  // Wait for a request that is still being intercepted, otherwise its handler fails after removal.
  await context.unrouteAll({ behavior: 'wait' });
  // The queue would retry on its own after its backoff; a reconnect signal makes it immediate.
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(sync).toHaveCount(0, { timeout: 15_000 });
  expect(await serverState(email)).toEqual([{ day_label: 'A', revision: 1, completed: true, sets: 30, done: 1 }]);
});

test('signing out with unsent work asks first and then clears the phone', async ({ page }) => {
  const email = await signUp(page);
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  await logFirstPressSet(page, '20');
  await page.getByRole('button', { name: 'Přehled' }).click();

  await page.getByRole('link', { name: 'Nastavení' }).click();
  await page.getByRole('button', { name: 'Odhlásit se' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('rozdělaný trénink');
  await page.getByRole('button', { name: 'Zpět' }).click();
  await page.getByRole('link', { name: 'Trénink' }).click();
  await expect(page.getByRole('button', { name: /Pokračovat v tréninku A/ })).toBeVisible();

  await page.getByRole('link', { name: 'Nastavení' }).click();
  await page.getByRole('button', { name: 'Odhlásit se' }).click();
  await page.getByRole('button', { name: 'Přesto odhlásit' }).click();
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Přihlásit se' }).click();
  await expect(page.getByRole('button', { name: 'Začít trénink A' })).toBeVisible();
  expect(await page.evaluate(async () => (await indexedDB.databases()).length)).toBeGreaterThan(0);
  expect(await serverState(email)).toEqual([]);
});

test('leave out a body area before the start and postpone an exercise during the workout', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: /Dnes něco vynechat/ }).click();
  await page.getByRole('group', { name: 'Vynechat partie' }).getByRole('button', { name: 'Nohy' }).click();

  // Both leg exercises are listed; one is replaced, the other stays skipped.
  await expect(page.getByLabel('Romanian Deadlift')).toHaveValue('');
  const instead = page.getByLabel('Hack Squat');
  await expect(instead.getByRole('option', { name: /Leg Press/ })).toHaveCount(0);
  await instead.selectOption({ label: 'Místo toho: Cable Crunch' });
  await page.getByRole('button', { name: 'Začít trénink A' }).click();

  await expect(page.getByTestId('progress')).toHaveText('Hotovo 0 z 27 sérií');
  await expect(page.getByRole('region', { name: 'Hack Squat' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Cable Crunch' })).toContainText('náhrada');
  await expect(page.getByRole('region', { name: 'Romanian Deadlift' })).toContainText('Přeskočeno');

  // Machine taken: move the exercise to the end, logged values travel with it.
  const cards = page.getByRole('region');
  await logFirstPressSet(page, '20');
  await expect(cards.first()).toHaveAttribute('aria-label', 'Low Incline Dumbbell Press');
  await page.getByRole('button', { name: 'Odložit cvik Low Incline Dumbbell Press na později' }).click();
  await expect(cards.first()).toHaveAttribute('aria-label', 'Cable Crunch');
  await expect(cards.last()).toHaveAttribute('aria-label', 'Low Incline Dumbbell Press');
  await expect(page.getByRole('button', { name: 'Odložit cvik Low Incline Dumbbell Press na později' })).toBeDisabled();
  await expect(cards.last().getByLabel('Váha, série 1')).toHaveValue('20');

  // A superset moves as a pair.
  await page.getByRole('button', { name: 'Odložit cvik Incline Lateral Raise na později' }).click();
  await expect(cards.nth(8)).toHaveAttribute('aria-label', 'Incline Lateral Raise');
  await expect(cards.last()).toHaveAttribute('aria-label', 'Chest Supported Rear Delt Fly');

  await expect(page.getByTestId('progress')).toHaveAttribute('data-saved', 'true');
  await page.reload();
  await expect(cards.first()).toHaveAttribute('aria-label', 'Cable Crunch');
  await expect(cards.last()).toHaveAttribute('aria-label', 'Chest Supported Rear Delt Fly');
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 1 z 27 sérií');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('reorder exercises, log a drop set and end an exercise early', async ({ page }) => {
  const email = await signUp(page);
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  const cards = page.locator('section[id^="exercise-"]');
  await expect(cards.first()).toHaveAttribute('aria-label', 'Low Incline Dumbbell Press');

  // The two shoulder exercises sit in one framed superset and move together.
  const superset = page.getByRole('group', { name: 'Superset' });
  await expect(superset.locator('section')).toHaveCount(2);
  await superset.getByRole('button', { name: 'Posunout cvik Incline Lateral Raise nahoru' }).click();
  await expect(cards.nth(4)).toHaveAttribute('aria-label', 'Incline Lateral Raise');
  await expect(cards.nth(5)).toHaveAttribute('aria-label', 'Chest Supported Rear Delt Fly');
  await expect(cards.nth(6)).toHaveAttribute('aria-label', 'Wide Grip Seated Cable Row');

  const press = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  await expect(press.getByRole('button', { name: /Posunout cvik .* nahoru/ })).toBeDisabled();
  await press.getByRole('button', { name: 'Posunout cvik Low Incline Dumbbell Press dolů' }).click();
  await expect(cards.first()).toHaveAttribute('aria-label', 'Hack Squat');

  // Set 2 becomes a drop of set 1: no rest in between, rest after the drop.
  await press.getByRole('button', { name: 'Shazovačka, série 2' }).click();
  await expect(press.getByTestId('exercise-progress')).toHaveText('0/2 sérií');
  await logFirstPressSet(page, '20');
  await expect(page.getByRole('timer')).toHaveCount(0);
  await press.getByLabel('Váha, shazovačka 1').fill('14');
  await press.getByLabel('Opakování, shazovačka 1').fill('6');
  await press.getByRole('button', { name: 'Hotovo, shazovačka 1' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await press.getByRole('button', { name: 'Přidat shazovačku, Low Incline Dumbbell Press' }).click();
  await expect(press.getByTestId('set-row')).toHaveCount(4);

  // Ending the exercise drops what was not done and folds the card.
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 2 z 31 sérií');
  await press.getByRole('button', { name: 'Ukončit cvik Low Incline Dumbbell Press' }).click();
  await expect(press.getByTestId('closed-summary')).toHaveText('Ukončeno · 20 kg × 8');
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 2 z 29 sérií');
  await press.getByRole('button', { name: 'Otevřít cvik Low Incline Dumbbell Press' }).click();
  await expect(press.getByTestId('set-row')).toHaveCount(2);

  await finish(page);
  await expect(page.getByTestId('next-day')).toHaveText('Trénink B');
  await expect.poll(async () => (await serverState(email))[0]?.done).toBe(2);
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  try {
    const { rows } = await db.query(
      `select ws.exercise_position::int as position, ws.weight_kg::float as weight, ws.drop_set
       from public.workout_sets ws join auth.users u on u.id = ws.user_id
       where u.email = $1 and ws.completed order by ws.set_number`,
      [email],
    );
    expect(rows).toEqual([
      { position: 2, weight: 20, drop_set: false },
      { position: 2, weight: 14, drop_set: true },
    ]);
  } finally {
    await db.end();
  }

  // Next time only the working set counts as "last time".
  await page.getByRole('button', { name: 'A', exact: false }).filter({ hasText: 'sérií' }).first().click();
  await expect(page.getByText('Minule 20 kg × 8', { exact: true })).toBeVisible();
});
