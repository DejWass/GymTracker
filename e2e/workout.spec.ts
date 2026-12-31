import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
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

/** Unfolds an exercise: only one is open at a time. */
async function open(card: Locator) {
  const toggle = card.getByTestId('exercise-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** Less frequent actions live in the sheet behind the "..." button of the open exercise. */
async function menuAction(card: Locator, name: string | RegExp) {
  await open(card);
  await card.getByRole('button', { name: /^Další akce/ }).click();
  await card.getByRole('button', { name }).click();
}

const uniqueName = (name: string) => `${name} ${Math.random().toString(36).slice(2, 8)}`;

/** Picks a machine from the shared list in the sheet of the open exercise, adding it first when asked. */
async function pickMachine(page: Page, card: Locator, name: string, add = false) {
  await card.getByRole('button', { name: /^Stroj:/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Hledat nebo přidat stroj').fill(name);
  if (add) await sheet.getByRole('button', { name: `Přidat stroj ${name}` }).click();
  // The row may carry a note under the name (linked to this exercise), so match the start only.
  else await sheet.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  await expect(card.getByRole('button', { name: `Stroj: ${name}` })).toBeVisible();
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
  await press.getByRole('group', { name: 'RIR, série 1' }).getByRole('button', { name: '2' }).click();
  await pressDone.click();
  // The finished set folds into a line and the next one takes its place.
  await expect(press.getByTestId('set-row').first()).toHaveAttribute('data-completed', 'true');
  await expect(press.getByTestId('set-row').first()).toContainText('22,5 kg × 8');
  await expect(press.getByTestId('set-row').first()).toContainText('RIR 2');
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 1 z 30 sérií');
  await expect(page.getByTestId('rest-left')).toHaveText(/^(3:00|2:5\d)$/);

  // Invalid input is flagged and not stored.
  await press.getByLabel('Opakování, série 2').fill('900');
  await expect(press.getByLabel('Opakování, série 2')).toHaveAttribute('aria-invalid', 'true');
  await press.getByLabel('Opakování, série 2').fill('');
  // "I do not know" is a value of its own, and the machine can be changed.
  const unknownRir = press.getByRole('group', { name: 'RIR, série 2' }).getByRole('button', { name: '?' });
  await unknownRir.click();
  // Steppers start from the prescribed range when there is nothing from last time.
  await press.getByRole('button', { name: 'Přidat opakování (série 2)' }).click();
  await expect(press.getByLabel('Opakování, série 2')).toHaveValue('6');
  await press.getByLabel('Opakování, série 2').fill('');
  // A weight typed to one decimal place is kept as typed; the stepper carries on from it by 2,5 kg.
  await press.getByLabel('Váha, série 2').fill('21,3');
  await press.getByRole('button', { name: 'Přidat váhu (série 2)' }).click();
  await expect(press.getByLabel('Váha, série 2')).toHaveValue('23,8');
  await press.getByRole('button', { name: 'Ubrat váhu (série 2)' }).click();
  await expect(press.getByLabel('Váha, série 2')).toHaveValue('21,3');
  await press.getByLabel('Váha, série 2').fill('');
  const row = page.getByRole('region', { name: 'Wide Grip Seated Cable Row' });
  await open(row);
  // Which machine is filled in depends on what other runs linked to this shared exercise; see the own-exercise test.
  const cable = uniqueName('Kladka');
  await pickMachine(page, row, cable, true);

  // Draft and timer survive a reload.
  await expect(page.getByTestId('progress')).toHaveAttribute('data-saved', 'true');
  await page.reload();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 1 z 30 sérií');
  await expect(press.getByTestId('set-row').first()).toContainText('22,5 kg × 8');
  await expect(unknownRir).toHaveAttribute('aria-pressed', 'true');
  await open(row);
  await expect(row.getByRole('button', { name: `Stroj: ${cable}` })).toBeVisible();
  await expect(page.getByTestId('rest-left')).toHaveText(/^2:[45]\d$/);
  await page.getByRole('button', { name: '+30 s' }).click();
  await expect(page.getByTestId('rest-left')).toHaveText(/^3:[12]\d$/);
  await page.getByRole('timer').getByRole('button', { name: 'Přeskočit' }).click();
  await expect(page.getByRole('timer')).toHaveCount(0);

  // Superset: no rest after the first exercise, rest after the second.
  const raise = page.getByRole('region', { name: 'Incline Lateral Raise' });
  await open(raise);
  await raise.getByLabel('Váha, série 1').fill('8');
  await raise.getByLabel('Opakování, série 1').fill('15');
  await raise.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await expect(page.getByRole('timer')).toHaveCount(0);
  // Ticking off one half of a superset unfolds the other half.
  const fly = page.getByRole('region', { name: 'Chest Supported Rear Delt Fly' });
  await expect(fly.getByTestId('exercise-toggle')).toHaveAttribute('aria-expanded', 'true');
  await fly.getByLabel('Váha, série 1').fill('6');
  await fly.getByLabel('Opakování, série 1').fill('15');
  await fly.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await expect(page.getByTestId('rest-left')).toHaveText(/^(2:00|1:5\d)$/);

  // Skip, substitute, add and remove sets.
  await menuAction(page.getByRole('region', { name: 'Hack Squat' }), 'Přeskočit cvik Hack Squat');
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 3 z 27 sérií');
  await menuAction(page.getByRole('region', { name: 'Pull-Ups' }), 'Nahradit cvik Pull-Ups');
  await page.getByLabel('Náhrada za Pull-Ups').selectOption({ label: 'Lat Pulldown' });
  await expect(page.getByRole('region', { name: 'Lat Pulldown' })).toContainText('náhrada');
  await expect(page.getByRole('region', { name: 'Pull-Ups' })).toHaveCount(0);
  await open(press);
  await press.getByRole('button', { name: 'Série', exact: true }).click();
  await menuAction(press, /Přidat zahřívací sérii/);
  await expect(press.getByTestId('set-row')).toHaveCount(5);
  await expect(press.getByLabel('Váha, zahřívací série')).toBeVisible();
  await menuAction(press, /Odebrat poslední sérii/);
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 3 z 28 sérií');
  // A warm-up set can be removed again on its own.
  await menuAction(press, /Odebrat zahřívací sérii/);
  await expect(press.getByTestId('set-row')).toHaveCount(3);
  // Items of the closed sheet are not rendered, so look them up by attribute.
  await expect(press.locator('button[aria-label^="Odebrat zahřívací sérii"]')).toBeDisabled();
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
  // By test id: the label also names the machine when the database links exactly one to the exercise.
  await expect(press.getByTestId('previous')).toContainText('22,5×8');
  await expect(press.getByLabel('Váha, série 1')).toHaveAttribute('placeholder', '22,5');
  await press.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await expect(press.getByTestId('set-row').first()).toContainText('22,5 kg × 8');
  // Skipped exercise left no previous values behind.
  await expect(page.getByRole('region', { name: 'Hack Squat' }).getByTestId('previous')).toHaveCount(0);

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
  await expect(press.getByTestId('previous')).toContainText('20×8');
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
  await menuAction(cards.first(), 'Odložit cvik Low Incline Dumbbell Press na později');
  await expect(cards.first()).toHaveAttribute('aria-label', 'Cable Crunch');
  await expect(cards.last()).toHaveAttribute('aria-label', 'Low Incline Dumbbell Press');
  await expect(page.locator('button[aria-label="Odložit cvik Low Incline Dumbbell Press na později"]')).toBeDisabled();
  await expect(cards.last().getByTestId('set-row').first()).toContainText('20 kg × 8');

  // A superset moves as a pair.
  await menuAction(page.getByRole('region', { name: 'Incline Lateral Raise' }), 'Odložit cvik Incline Lateral Raise na později');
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
  await menuAction(superset.getByRole('region', { name: 'Incline Lateral Raise' }), 'Posunout cvik Incline Lateral Raise nahoru');
  await expect(cards.nth(4)).toHaveAttribute('aria-label', 'Incline Lateral Raise');
  await expect(cards.nth(5)).toHaveAttribute('aria-label', 'Chest Supported Rear Delt Fly');
  await expect(cards.nth(6)).toHaveAttribute('aria-label', 'Wide Grip Seated Cable Row');

  const press = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  await open(press);
  await expect(press.locator('button[aria-label$="nahoru"]')).toBeDisabled();
  await menuAction(press, 'Posunout cvik Low Incline Dumbbell Press dolů');
  await expect(cards.first()).toHaveAttribute('aria-label', 'Hack Squat');

  // Set 2 becomes a drop of set 1: no rest in between, rest after the drop.
  await press.getByTestId('set-row').nth(1).click();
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

  // The exercise's own screen: the drop set follows its set and adds to the volume.
  await page.getByRole('link', { name: 'Progres' }).click();
  await page.getByRole('list', { name: 'Cviky', exact: true }).getByRole('link', { name: /Low Incline Dumbbell Press/ }).click();
  const workouts = page.getByRole('list', { name: 'Tréninky cviku' });
  await expect(workouts).toContainText('20 × 8 → 6');
  await expect(workouts).toContainText('objem 244 kg, z toho shazovačky 84 kg');
});

test('machines: shared list, favourites first, previous values and progress per machine', async ({ page }) => {
  await signUp(page);
  const press = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  const first = uniqueName('Lavice A');
  const second = uniqueName('Lavice B');

  // First workout on a machine added on the spot.
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  await pickMachine(page, press, first, true);
  await logFirstPressSet(page, '20');
  await finish(page);

  // Next time the same machine is preselected together with its numbers.
  await page.getByRole('button', { name: 'Začít trénink B' }).click();
  await expect(press.getByRole('button', { name: `Stroj: ${first}` })).toBeVisible();
  await expect(press.getByTestId('previous')).toHaveText('20×8');
  await expect(press.getByLabel('Váha, série 1')).toHaveAttribute('placeholder', '20');

  // Another machine starts from scratch: numbers from the first one are not offered.
  await pickMachine(page, press, second, true);
  await expect(press.getByTestId('first-time')).toBeVisible();
  await expect(press.getByTestId('previous')).toHaveCount(0);
  await expect(press.getByLabel('Váha, série 1')).toHaveAttribute('placeholder', '');
  await expect(press.getByRole('button', { name: 'Hotovo, série 1' })).toBeDisabled();
  await press.getByLabel('Váha, série 1').fill('30');
  await press.getByLabel('Opakování, série 1').fill('6');
  await press.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await finish(page);

  // Third workout: starts on the last machine; switching back brings the first machine's numbers.
  await page.getByRole('button', { name: 'Začít trénink C' }).click();
  await expect(press.getByRole('button', { name: `Stroj: ${second}` })).toBeVisible();
  await expect(press.getByTestId('previous')).toHaveText('30×6');
  await press.getByRole('button', { name: /^Stroj:/ }).click();
  const sheet = page.getByRole('dialog');
  // A favourite goes to the top of the list, right under "no machine".
  await sheet.getByLabel('Hledat nebo přidat stroj').fill(first);
  await sheet.getByRole('button', { name: `Oblíbený, ${first}` }).click();
  await expect(sheet.getByRole('button', { name: `Oblíbený, ${first}` })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByLabel('Hledat nebo přidat stroj').fill('');
  await expect(sheet.getByRole('list', { name: 'Stroje' }).getByRole('listitem').nth(1)).toContainText(first);
  await sheet.getByRole('button', { name: new RegExp(`^${first}`) }).click();
  await expect(press.getByRole('button', { name: `Stroj: ${first}` })).toBeVisible();
  await expect(press.getByTestId('previous')).toHaveText('20×8');
  await expect(press.getByLabel('Váha, série 1')).toHaveAttribute('placeholder', '20');
  await expect(page.getByTestId('progress')).toHaveAttribute('data-saved', 'true');
  await page.reload();
  await expect(press.getByRole('button', { name: `Stroj: ${first}` })).toBeVisible();
  await expect(press.getByTestId('previous')).toHaveText('20×8');
  await page.getByRole('button', { name: 'Zahodit trénink' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zahodit' }).click();

  // Progress keeps one series per machine.
  await page.getByRole('link', { name: 'Progres' }).click();
  const series = page.getByRole('listitem').filter({ hasText: 'Low Incline Dumbbell Press' });
  await expect(series).toHaveCount(2);
  await expect(series.filter({ hasText: first })).toContainText('nejlepší 20 × 8');
  await expect(series.filter({ hasText: second })).toContainText('nejlepší 30 × 6');

  // Management: own machines can be renamed and deleted; history keeps the name.
  await page.getByRole('link', { name: 'Nastavení' }).click();
  await page.getByRole('link', { name: /Stroje/ }).click();
  await page.getByLabel('Hledat nebo přidat stroj').fill(second);
  await page.getByRole('button', { name: `Přejmenovat ${second}` }).click();
  const renamed = uniqueName('Lavice C');
  await page.getByLabel(`Nový název, ${second}`).fill(renamed);
  await page.getByRole('button', { name: 'Uložit' }).click();
  await page.getByLabel('Hledat nebo přidat stroj').fill(renamed);
  await page.getByRole('button', { name: `Smazat ${renamed}` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Smazat' }).click();
  await expect(page.getByText('Nic takového v seznamu není.')).toBeVisible();
  await page.getByRole('link', { name: 'Progres' }).click();
  await expect(series.filter({ hasText: second })).toContainText('nejlepší 30 × 6');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('free workout: starts empty, exercises are added while training, the plan rotation is left alone', async ({ page }) => {
  await signUp(page);

  // A planned workout first, with one exercise added on top for today only.
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 0 z 30 sérií');
  await page.getByRole('button', { name: 'Přidat cvik' }).click();
  let catalog = page.getByRole('dialog');
  await catalog.getByLabel('Hledat cvik').fill('Leg Press');
  await catalog.getByRole('button', { name: 'Leg Press', exact: true }).click();
  const legPress = page.getByRole('region', { name: 'Leg Press' });
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 0 z 33 sérií');
  // Not in the plan: the default prescription.
  await expect(legPress).toContainText('3 × 8–12');
  await legPress.getByLabel('Váha, série 1').fill('150');
  await legPress.getByLabel('Opakování, série 1').fill('10');
  await legPress.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await finish(page);
  await expect(page.getByTestId('next-day')).toHaveText('Trénink B');

  // The free workout starts with nothing in it and cannot be finished empty.
  await page.getByRole('button', { name: 'Volný trénink' }).click();
  await expect(page.getByRole('heading', { name: 'Volný trénink' })).toBeVisible();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 0 z 0 sérií');
  await expect(page.getByText('Volný trénink je zatím prázdný. Přidej první cvik.')).toBeVisible();
  await expect(page.getByText('Zatím žádný cvik')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dokončit trénink' })).toBeDisabled();

  // Leg Press comes with the numbers from the planned workout.
  await page.getByRole('button', { name: 'Přidat cvik' }).click();
  catalog = page.getByRole('dialog');
  await catalog.getByLabel('Hledat cvik').fill('Leg Press');
  await catalog.getByRole('button', { name: 'Leg Press', exact: true }).click();
  await expect(legPress.getByTestId('previous')).toContainText('150×10');
  await expect(legPress.getByLabel('Váha, série 1')).toHaveAttribute('placeholder', '150');
  // An exercise from the plan keeps its prescription from there.
  await page.getByRole('button', { name: 'Přidat cvik' }).click();
  await catalog.getByLabel('Hledat cvik').fill('Hack Squat');
  await catalog.getByRole('button', { name: 'Hack Squat', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Hack Squat' })).toContainText('3 × 8–12');
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 0 z 6 sérií');

  // The draft survives a reload and the overview offers to continue it.
  await expect(page.getByTestId('progress')).toHaveAttribute('data-saved', 'true');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Volný trénink' })).toBeVisible();
  await page.getByRole('button', { name: 'Přehled' }).click();
  await expect(page.getByRole('button', { name: 'Volný trénink' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Pokračovat ve volném tréninku/ }).click();

  await open(legPress);
  await legPress.getByLabel('Váha, série 1').fill('155');
  await legPress.getByLabel('Opakování, série 1').fill('8');
  await legPress.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await finish(page);

  // The rotation carries on where the plan left off, and history names the workout.
  await expect(page.getByTestId('next-day')).toHaveText('Trénink B');
  await expect(page.getByText(/^Naposledy: volný trénink/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Synchronizace' })).toHaveCount(0, { timeout: 15_000 });
  await page.reload();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink B');
  await page.getByRole('link', { name: 'Historie' }).click();
  const sessions = page.getByRole('list', { name: 'Tréninky' }).getByRole('listitem');
  await expect(sessions.first()).toContainText('Volný trénink');
  await expect(sessions.first()).toContainText('1 z 6 sérií');
  await expect(sessions.nth(1)).toContainText('Trénink A');
});

test('several plans: create, edit, switch, rename and delete; the rotation starts over after a switch', async ({ page }) => {
  await signUp(page);

  // Any day can be done out of turn; the rotation carries on after it.
  await expect(page.getByTestId('day-choice')).toHaveText('Chceš dnes jiný den? Klepni na něj.');
  await page.getByRole('navigation', { name: 'Dny plánu' }).getByRole('button', { name: /^C/ }).click();
  await expect(page.getByTestId('day-choice')).toContainText('Vybráno mimo pořadí: trénink C');
  await page.getByRole('button', { name: 'Začít trénink C' }).click();
  // While a workout is in progress another day cannot be started, and the overview says so.
  await page.getByRole('button', { name: 'Přehled' }).click();
  await expect(page.getByTestId('day-choice')).toHaveText('Máš rozdělaný trénink C. Jiný půjde začít, až ho dokončíš nebo zahodíš.');
  await page.getByRole('navigation', { name: 'Dny plánu' }).getByRole('button', { name: /^A/ }).click();
  await expect(page.getByRole('button', { name: /^Začít trénink/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Pokračovat v tréninku C/ }).click();
  await logFirstPressSet(page, '20');
  await finish(page);
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');

  // One plan to begin with: the active one, which cannot be deleted.
  await page.getByRole('link', { name: 'Plány' }).click();
  await expect(page.getByRole('heading', { name: 'Plány' })).toBeVisible();
  const plans = page.getByRole('list', { name: 'Plány' });
  const original = plans.getByRole('region', { name: 'Full Body Club A/B/C' });
  await expect(original).toContainText('Aktivní');
  await expect(original).toContainText('3 dny · A / B / C');
  await expect(original.getByRole('button', { name: /^Smazat plán/ })).toBeDisabled();

  // A copy, then an empty one that goes straight to the editor.
  await page.getByRole('button', { name: 'Nový plán' }).click();
  let form = page.getByRole('dialog', { name: 'Nový plán' });
  await expect(form.getByRole('button', { name: 'Založit plán' })).toBeDisabled();
  await form.getByLabel('Název plánu').fill('full body club a/b/c');
  await form.getByRole('button', { name: 'Založit plán' }).click();
  await expect(form.getByRole('alert')).toContainText('s tímhle názvem už máš');
  await form.getByLabel('Název plánu').fill('Kopie');
  await form.getByRole('button', { name: 'Založit plán' }).click();
  const copy = plans.getByRole('region', { name: 'Kopie' });
  await expect(copy).toContainText('3 dny · A / B / C');
  await expect(copy).not.toContainText('Aktivní');

  await page.getByRole('button', { name: 'Nový plán' }).click();
  form = page.getByRole('dialog', { name: 'Nový plán' });
  await form.getByLabel('Název plánu').fill('Síla');
  await form.getByRole('radio', { name: /^Prázdný/ }).check();
  await form.getByRole('button', { name: 'Založit plán' }).click();
  await expect(page.getByRole('heading', { name: 'Síla' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Dny plánu' }).getByRole('button', { name: 'Den', exact: true }).click();
  await page.getByRole('button', { name: 'Přidat cvik' }).click();
  const catalog = page.getByRole('dialog');
  await catalog.getByLabel('Hledat cvik').fill('Deadlift');
  await catalog.getByRole('button', { name: 'Deadlift', exact: true }).click();
  await page.getByRole('button', { name: 'Uložit plán' }).click();

  // Back on the list: the new plan is there, not active until switched to.
  await expect(page.getByRole('heading', { name: 'Plány' })).toBeVisible();
  const strength = plans.getByRole('region', { name: 'Síla' });
  await expect(strength).toContainText('1 den · A · 3 sérií');
  await page.getByRole('link', { name: 'Přehled' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');
  await expect(page.getByRole('region', { name: 'Cviky, trénink A' })).toContainText('Low Incline Dumbbell Press');

  // Switching: the overview follows the new plan and shows its name.
  await page.getByRole('link', { name: 'Plány' }).click();
  await strength.getByRole('button', { name: 'Nastavit jako aktivní' }).click();
  await expect(strength).toContainText('Aktivní');
  await expect(original).not.toContainText('Aktivní');
  await page.getByRole('link', { name: 'Přehled' }).click();
  await expect(page.getByText('Další v pořadí · Síla')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Cviky, trénink A' })).toContainText('Deadlift');
  await expect(page.getByRole('region', { name: 'Cviky, trénink A' })).not.toContainText('Low Incline Dumbbell Press');

  // Back to the copy: its rotation starts from the first day, although C was the last one done.
  await page.getByRole('link', { name: 'Plány' }).click();
  await copy.getByRole('button', { name: 'Nastavit jako aktivní' }).click();
  await expect(copy).toContainText('Aktivní');
  await copy.getByRole('button', { name: 'Přejmenovat plán Kopie' }).click();
  const rename = page.getByRole('dialog', { name: 'Přejmenovat plán' });
  await rename.getByLabel('Název plánu').fill('Objem');
  await rename.getByRole('button', { name: 'Uložit název' }).click();
  const volume = plans.getByRole('region', { name: 'Objem' });
  await expect(volume).toContainText('Aktivní');
  await page.getByRole('link', { name: 'Přehled' }).click();
  await expect(page.getByText('Další v pořadí · Objem')).toBeVisible();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');

  // Deleting the active plan hands over to the one that was active before it.
  await page.getByRole('link', { name: 'Plány' }).click();
  await volume.getByRole('button', { name: 'Smazat plán Objem' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('aktivní plán');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Smazat plán' }).click();
  await expect(plans.getByRole('listitem')).toHaveCount(2);
  await expect(strength).toContainText('Aktivní');
  await expect(original).not.toContainText('Aktivní');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('machine set in the plan and bodyweight kept in settings are filled in at the start', async ({ page }) => {
  await signUp(page);

  // Bodyweight is kept with the account; nonsense is refused.
  await page.getByRole('navigation', { name: 'Hlavní' }).getByRole('link', { name: 'Nastavení' }).click();
  const weight = page.getByLabel('Tělesná váha v kg');
  await weight.fill('5');
  await expect(page.getByRole('alert')).toContainText('Zadej váhu mezi 20 a 400 kg');
  await expect(page.getByRole('button', { name: 'Uložit váhu' })).toBeDisabled();
  await weight.fill('82,5');
  await page.getByRole('button', { name: 'Uložit váhu' }).click();
  await expect(page.getByRole('button', { name: 'Uloženo' })).toBeVisible();

  // The plan chooses a machine for Hack Squat.
  await page.getByRole('link', { name: 'Trénink' }).click();
  await page.getByRole('link', { name: 'Upravit plán' }).click();
  const row = page.getByRole('region', { name: 'Hack Squat' });
  await row.getByRole('button', { expanded: false }).click();
  await row.getByRole('button', { name: 'Stroj: podle minula' }).click();
  const machine = uniqueName('Hack u okna');
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: /^Podle minula/ })).toBeVisible();
  await sheet.getByLabel('Hledat nebo přidat stroj').fill(machine);
  await sheet.getByRole('button', { name: `Přidat stroj ${machine}` }).click();
  await expect(row.getByRole('button', { name: `Stroj: ${machine}` })).toBeVisible();
  await page.getByRole('button', { name: 'Uložit plán' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');

  // The workout starts on that machine and with the bodyweight from settings.
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  const squat = page.getByRole('region', { name: 'Hack Squat' });
  await open(squat);
  await expect(squat.getByRole('button', { name: `Stroj: ${machine}` })).toBeVisible();
  await expect(page.getByLabel('Tělesná váha v kg')).toHaveValue('82,5');

  // Both can be changed for the day; next time the plan and the settings apply again.
  const other = uniqueName('Hack u dveří');
  await pickMachine(page, squat, other, true);
  await squat.getByLabel('Váha, série 1').fill('100');
  await squat.getByLabel('Opakování, série 1').fill('10');
  await squat.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await page.getByLabel('Tělesná váha v kg').fill('84');
  await page.getByLabel('Tělesná váha v kg').blur();
  await expect(page.getByTestId('progress')).toHaveAttribute('data-saved', 'true');
  await finish(page);
  await page.getByRole('navigation', { name: 'Dny plánu' }).getByRole('button', { name: /^A/ }).click();
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  await open(squat);
  await expect(squat.getByRole('button', { name: `Stroj: ${machine}` })).toBeVisible();
  // Numbers from the other machine are no baseline on the plan's machine.
  await expect(squat.getByTestId('previous')).toHaveCount(0);
  await expect(page.getByLabel('Tělesná váha v kg')).toHaveValue('82,5');
});

test('build an own plan: days, exercises, prescription and superset; reset to the default', async ({ page }) => {
  await signUp(page);
  await page.getByRole('link', { name: 'Upravit plán' }).click();
  await expect(page.getByRole('heading', { name: 'Full Body Club A/B/C' })).toBeVisible();
  const save = page.getByRole('button', { name: /Uložit plán|Žádné změny/ });
  await expect(save).toBeDisabled();

  // A new day gets the next free letter and cannot be saved empty.
  const days = page.getByRole('navigation', { name: 'Dny plánu' });
  await days.getByRole('button', { name: 'Den', exact: true }).click();
  await expect(days.getByRole('button', { name: 'D', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Den D nemá žádný cvik.')).toBeVisible();
  await expect(save).toBeDisabled();
  await page.getByLabel('Název dne').fill('Nohy');

  // Two exercises from the catalog, the first one with its own prescription, linked as a superset.
  await page.getByRole('button', { name: 'Přidat cvik' }).click();
  const catalog = page.getByRole('dialog');
  await catalog.getByLabel('Hledat cvik').fill('squat');
  await catalog.getByRole('button', { name: 'Back Squat' }).click();
  const squat = page.getByRole('region', { name: 'Back Squat' });
  await squat.getByRole('button', { name: 'Více: Série' }).click();
  await squat.getByRole('button', { name: 'Méně: Opakování od' }).click();
  await squat.getByRole('button', { name: 'Méně: Opakování od' }).click();
  await squat.getByRole('button', { name: 'Méně: Opakování do' }).click();
  await squat.getByRole('button', { name: 'Méně: Opakování do' }).click();
  await squat.getByRole('button', { name: 'Méně: Opakování do' }).click();
  await squat.getByRole('button', { name: 'Méně: Opakování do' }).click();
  await expect(squat).toContainText('4 × 6–8');
  await page.getByRole('button', { name: 'Přidat cvik' }).click();
  await catalog.getByLabel('Hledat cvik').fill('lytka');
  await catalog.getByRole('button', { name: 'Seated Calf Raise' }).click();
  await squat.getByRole('button', { name: /Back Squat/ }).first().click();
  await squat.getByRole('button', { name: 'Superset s dalším' }).click();
  await expect(squat).toContainText('superset s dalším');

  // Day order decides the rotation: move the new day to the front.
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Posunout den dřív' }).click();
  await expect(page.getByRole('button', { name: 'Posunout den dřív' })).toBeDisabled();

  // One of the old days goes away.
  await days.getByRole('button', { name: 'C', exact: true }).click();
  await page.getByRole('button', { name: 'Smazat den C' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Smazat den' }).click();
  await expect(days.getByRole('button', { name: 'C', exact: true })).toHaveCount(0);

  await save.click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink Nohy');
  await expect(page.getByRole('navigation', { name: 'Dny plánu' }).getByRole('button')).toHaveText([/^Nohy/, /^A/, /^B/]);
  const list = page.getByRole('list');
  await expect(list.getByRole('listitem')).toHaveText([/Back Squat.*4 × 6–8/, /Seated Calf Raise.*3 × 8–12/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // The workout follows the new plan: the pair is a superset without a rest in between.
  await page.getByRole('button', { name: 'Začít trénink Nohy' }).click();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 0 z 7 sérií');
  const superset = page.getByRole('group', { name: 'Superset' });
  await expect(superset.locator('section')).toHaveCount(2);
  const squatCard = page.getByRole('region', { name: 'Back Squat' });
  await squatCard.getByLabel('Váha, série 1').fill('100');
  await squatCard.getByLabel('Opakování, série 1').fill('6');
  await squatCard.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await finish(page);
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');

  // Leaving with unsaved edits asks first; the default plan can be brought back.
  await page.getByRole('link', { name: 'Upravit plán' }).click();
  await page.getByLabel('Název dne').fill('Jinak');
  await page.getByRole('button', { name: 'Přehled' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zpět k úpravám' }).click();
  await page.getByRole('button', { name: 'Vrátit výchozí plán' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Vrátit výchozí' }).click();
  await expect(page.getByRole('navigation', { name: 'Dny plánu' }).getByRole('button')).toHaveText([/^A/, /^B/, /^C/]);
  // The logged workout is still in the history under its own name.
  await page.getByRole('link', { name: 'Historie' }).click();
  await expect(page.getByRole('list', { name: 'Tréninky' }).getByRole('listitem').first()).toContainText('Trénink Nohy');
});

test('own exercise: add it, link a machine, use it in the plan; it cannot be deleted while in use', async ({ page }) => {
  await signUp(page);
  const name = uniqueName('Landmine Press');
  const machine = uniqueName('Landmine');
  const other = uniqueName('Jiný stroj');

  // Catalog management: a new exercise, then the machine it is done on.
  await page.getByRole('navigation', { name: 'Hlavní' }).getByRole('link', { name: 'Nastavení' }).click();
  await page.getByRole('link', { name: /Cviky/ }).click();
  await expect(page.getByRole('heading', { name: 'Cviky' })).toBeVisible();
  await page.getByLabel('Hledat cvik').fill(name);
  await page.getByRole('button', { name: 'Nový cvik' }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByLabel('Název cviku')).toHaveValue(name);
  await expect(form.getByRole('button', { name: 'Přidat cvik' })).toBeDisabled();
  await form.getByLabel('Hlavní partie').selectOption({ label: 'prsa' });
  await form.getByLabel('Jak se počítá váha').selectOption({ label: 'váha celkem' });
  await form.getByRole('button', { name: 'Přidat cvik' }).click();

  const item = page.getByRole('region', { name });
  await expect(item).toContainText('váha celkem · vlastní');
  await item.getByRole('button', { name: 'Přidat stroj' }).click();
  const picker = page.getByRole('dialog');
  await picker.getByLabel('Hledat nebo přidat stroj').fill(machine);
  await picker.getByRole('button', { name: `Přidat stroj ${machine}` }).click();
  await expect(item.getByRole('list', { name: `Stroje pro ${name}` }).getByRole('listitem')).toHaveText([machine]);
  await expect(item).toContainText('stroje: 1');

  // A built-in exercise offers no editing.
  await page.getByLabel('Hledat cvik').fill('Hack Squat');
  await page.getByRole('region', { name: 'Hack Squat' }).getByRole('button').first().click();
  await expect(page.getByRole('region', { name: 'Hack Squat' })).toContainText('Vestavěný cvik');

  // A second machine, not linked to anything, to compare the order in the picker.
  await page.getByRole('navigation', { name: 'Hlavní' }).getByRole('link', { name: 'Nastavení' }).click();
  await page.getByRole('link', { name: /Stroje/ }).click();
  await page.getByLabel('Hledat nebo přidat stroj').fill(other);
  await page.getByRole('button', { name: `Přidat stroj ${other}` }).click();
  await page.getByLabel('Hledat nebo přidat stroj').fill(other);
  await page.getByRole('button', { name: `Oblíbený, ${other}` }).click();
  await expect(page.getByRole('button', { name: `Oblíbený, ${other}` })).toHaveAttribute('aria-pressed', 'true');

  // The plan can use the new exercise, and a brand new one can be created right from the picker.
  await page.getByRole('link', { name: 'Trénink' }).click();
  await page.getByRole('link', { name: 'Upravit plán' }).click();
  const days = page.getByRole('navigation', { name: 'Dny plánu' });
  await days.getByRole('button', { name: 'Den', exact: true }).click();
  await page.getByRole('button', { name: 'Přidat cvik' }).click();
  const catalog = page.getByRole('dialog');
  await catalog.getByLabel('Hledat cvik').fill(name);
  await catalog.getByRole('button', { name }).click();
  const second = uniqueName('Kettlebell Swing');
  await page.getByRole('button', { name: 'Přidat cvik' }).click();
  await catalog.getByLabel('Hledat cvik').fill(second);
  await catalog.getByRole('button', { name: 'Nový vlastní cvik' }).click();
  await catalog.getByLabel('Hlavní partie').selectOption({ label: 'hýždě' });
  await catalog.getByLabel('Jak se počítá váha').selectOption({ label: 'váha celkem' });
  await catalog.getByRole('button', { name: 'Přidat cvik' }).click();
  await expect(page.getByRole('region', { name: second })).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Posunout den dřív' }).click();
  await page.getByRole('button', { name: 'Uložit plán' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink D');

  // Never done before: the only machine linked to the exercise is filled in.
  await page.getByRole('button', { name: 'Začít trénink D' }).click();
  const card = page.getByRole('region', { name });
  await expect(card.getByRole('button', { name: `Stroj: ${machine}` })).toBeVisible();
  // Nothing was logged anywhere yet, so there is no other machine to explain away.
  await expect(card.getByTestId('first-time')).toHaveCount(0);
  // In the picker the machine linked to the exercise is offered first, even before a favourite.
  await card.getByRole('button', { name: /^Stroj:/ }).click();
  const sheet = page.getByRole('dialog');
  const machines = sheet.getByRole('list', { name: 'Stroje' }).getByRole('listitem');
  // Only the exercise's own machines at first: "no machine" and the linked one.
  await expect(machines).toHaveCount(2);
  await expect(machines.nth(1)).toContainText(machine);
  await expect(machines.nth(1)).toContainText('k tomuto cviku');
  // The rest of the list is one tap away, favourites first; a search looks through all of it anyway.
  await sheet.getByRole('button', { name: /^Zobrazit všechny stroje/ }).click();
  await expect(machines.nth(2)).toContainText(other);
  await expect(sheet.getByRole('button', { name: /^Zobrazit všechny stroje/ })).toHaveCount(0);
  // Logged without a machine, as workouts were before machines got filled in.
  await sheet.getByRole('button', { name: /^Bez stroje/ }).click();
  await expect(card.getByRole('button', { name: 'Stroj: neuvedeno' })).toBeVisible();
  await card.getByLabel('Váha, série 1').fill('40');
  await card.getByLabel('Opakování, série 1').fill('10');
  await card.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await finish(page);
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');
  await page.getByRole('navigation', { name: 'Dny plánu' }).getByRole('button', { name: /^D/ }).click();
  await expect(page.getByTestId('last-time').first()).toHaveText('Minule 40 kg × 10');

  // Next time the machine is filled in again and takes over the numbers logged without one.
  await page.getByRole('button', { name: 'Začít trénink D' }).click();
  await expect(card.getByRole('button', { name: `Stroj: ${machine}` })).toBeVisible();
  await expect(card.getByTestId('previous')).toContainText('40×10');
  await expect(card.getByLabel('Váha, série 1')).toHaveAttribute('placeholder', '40');
  await expect(card.getByTestId('first-time')).toHaveCount(0);
  // Another machine starts from scratch; back on the default one the numbers return.
  await pickMachine(page, card, other);
  await expect(card.getByTestId('first-time')).toBeVisible();
  await pickMachine(page, card, machine);
  await expect(card.getByTestId('previous')).toContainText('40×10');
  await page.getByRole('button', { name: 'Zahodit trénink' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zahodit' }).click();

  // In a plan and in the history: it can be renamed, not deleted.
  await page.getByRole('navigation', { name: 'Hlavní' }).getByRole('link', { name: 'Nastavení' }).click();
  await page.getByRole('link', { name: /Cviky/ }).click();
  await page.getByLabel('Hledat cvik').fill(name);
  await item.getByRole('button').first().click();
  await item.getByRole('button', { name: 'Smazat cvik' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Smazat' }).click();
  await expect(item.getByRole('alert')).toContainText('smazat nejde');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('timed exercise: target in seconds, typed or stepped time, saved, shown and exported', async ({ page }) => {
  await signUp(page);

  // A hold goes into the plan with a target in seconds and no RIR.
  await page.getByRole('link', { name: 'Upravit plán' }).click();
  await page.getByRole('navigation', { name: 'Dny plánu' }).getByRole('button', { name: 'Den', exact: true }).click();
  await page.getByRole('button', { name: 'Přidat cvik' }).click();
  const catalog = page.getByRole('dialog');
  await catalog.getByLabel('Hledat cvik').fill('isometric');
  await catalog.getByRole('button', { name: 'Isometric Back Extension Hold' }).click();
  const row = page.getByRole('region', { name: 'Isometric Back Extension Hold' });
  await expect(row).toContainText('3 × 30–60 s');
  await expect(row.getByRole('group', { name: 'RIR od' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Méně: Čas do' }).click();
  await expect(row).toContainText('3 × 30–55 s');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Posunout den dřív' }).click();
  await page.getByRole('button', { name: 'Uložit plán' }).click();
  await expect(page.getByRole('list').getByRole('listitem')).toHaveText([/Isometric Back Extension Hold.*3 × 30–55 s/]);

  // Logging: no repetitions and no RIR, just seconds.
  await page.getByRole('button', { name: 'Začít trénink D' }).click();
  const card = page.getByRole('region', { name: 'Isometric Back Extension Hold' });
  await expect(card).toContainText('3 × 30–55 s');
  await expect(card.getByLabel('Opakování, série 1')).toHaveCount(0);
  await expect(card.getByRole('group', { name: 'RIR, série 1' })).toHaveCount(0);
  // A hold is neither assisted nor dropped, so those switches are not offered.
  await expect(card.getByRole('group', { name: 'Typ zátěže' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: /^Přidat shazovačku/ })).toHaveCount(0);
  const done = card.getByRole('button', { name: 'Hotovo, série 1' });
  await expect(done).toBeDisabled();
  // The time is measured elsewhere (a watch) and typed in.
  await card.getByLabel('Čas, série 1').fill('0');
  await expect(card.getByLabel('Čas, série 1')).toHaveAttribute('aria-invalid', 'true');
  await expect(done).toBeDisabled();
  await card.getByLabel('Čas, série 1').fill('45');
  await done.click();
  await expect(card.getByTestId('set-row').first()).toContainText('45 s');
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 1 z 3 sérií');
  await expect(page.getByRole('timer')).toBeVisible();

  // Second hold with a load, by the stepper: it starts from the target.
  await card.getByRole('button', { name: 'Přidat čas (série 2)' }).click();
  await expect(card.getByLabel('Čas, série 2')).toHaveValue('30');
  await expect(card.getByRole('button', { name: 'Shazovačka, série 2' })).toHaveCount(0);
  await card.getByLabel('Váha, série 2').fill('10');
  await card.getByRole('button', { name: 'Hotovo, série 2' }).click();

  await expect(page.getByTestId('progress')).toHaveAttribute('data-saved', 'true');
  await page.reload();
  await expect(card.getByTestId('set-row').first()).toContainText('45 s');
  await expect(card.getByTestId('set-row').nth(1)).toContainText('10 kg × 30 s');
  await finish(page);
  await expect(page.getByRole('region', { name: 'Synchronizace' })).toHaveCount(0, { timeout: 15_000 });

  // History, editing, progress and the export all speak seconds.
  await page.getByRole('link', { name: 'Historie' }).click();
  const sessions = page.getByRole('list', { name: 'Tréninky' }).getByRole('listitem');
  await expect(sessions.first()).toContainText('2 z 3 sérií');
  await sessions.first().getByRole('link').click();
  const edited = page.getByRole('region', { name: 'Isometric Back Extension Hold' });
  await expect(edited.getByLabel('Čas, série 1')).toHaveValue('45');
  await expect(edited.getByLabel('Opakování, série 1')).toHaveCount(0);
  await page.getByRole('link', { name: 'Historie' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Exportovat moje data/ }).click();
  const exported = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  const sets = exported.sessions[0].workout_sets.filter((s: { completed: boolean }) => s.completed);
  expect(sets.map((s: { tracking_type: string; duration_seconds: number; reps: number | null }) => [s.tracking_type, s.duration_seconds, s.reps]).sort()).toEqual([
    ['duration', 30, null],
    ['duration', 45, null],
  ]);

  await page.getByRole('link', { name: 'Progres' }).click();
  await expect(page.getByRole('row', { name: /^spodní záda/ })).toContainText('2');
  const stats = page.getByRole('listitem').filter({ hasText: 'Isometric Back Extension Hold' });
  await expect(stats).toContainText('nejlepší 10 × 30 s');
  await expect(stats).toContainText('cvik na čas');

  // Next time the seconds are offered again.
  await page.getByRole('link', { name: 'Trénink' }).click();
  await page.getByRole('navigation', { name: 'Dny plánu' }).getByRole('button', { name: /^D/ }).click();
  await expect(page.getByTestId('last-time').first()).toHaveText('Minule 0 kg × 45 s · 10 kg × 30 s');
});
