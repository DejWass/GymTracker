import { execFileSync } from 'node:child_process';
import { expect, test, type Browser, type Page } from '@playwright/test';
import pg from 'pg';

// Requires the local Supabase stack (npm run db:start) and .env.local (npm run env:local).
const password = 'correct-horse-battery';

async function newUser(browser: Browser, name: string): Promise<{ page: Page; email: string }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = `e2e-${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  await page.goto('/#/registrace');
  await page.getByLabel('Jméno').fill(name);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill(password);
  await page.getByRole('button', { name: 'Zaregistrovat se' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');
  return { page, email };
}

async function userCount(email: string): Promise<number> {
  const db = new pg.Client({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });
  await db.connect();
  try {
    const { rows } = await db.query(
      `select (select count(*) from auth.users where email = $1)::int
            + (select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email = $1)::int as n`,
      [email],
    );
    return rows[0].n;
  } finally {
    await db.end();
  }
}

test('group: invite, join, opt-in feed, revoke sharing, remove member', async ({ browser }) => {
  const alice = await newUser(browser, 'Alice');
  const bob = await newUser(browser, 'Bob');

  // Alice logs one workout.
  await alice.page.getByRole('button', { name: 'Začít trénink A' }).click();
  const press = alice.page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  await press.getByLabel('Váha, série 1').fill('20');
  await press.getByLabel('Opakování, série 1').fill('8');
  await press.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await alice.page.getByRole('button', { name: 'Dokončit trénink' }).click();
  await alice.page.getByRole('button', { name: 'Přesto dokončit' }).click();
  await expect(alice.page.getByRole('region', { name: 'Synchronizace' })).toHaveCount(0, { timeout: 15_000 });

  // She creates a group and an invite.
  await alice.page.getByRole('link', { name: 'Skupina' }).click();
  await expect(alice.page.getByText('Zatím nejsi v žádné skupině.')).toBeVisible();
  await expect(alice.page.getByRole('checkbox')).not.toBeChecked();
  await alice.page.getByLabel('Založit novou skupinu').fill('Parta');
  await alice.page.getByRole('button', { name: 'Založit skupinu' }).click();
  const aliceGroup = alice.page.getByRole('region', { name: 'Skupina Parta' });
  await expect(aliceGroup.getByRole('list', { name: 'Členové' }).getByRole('listitem')).toHaveText([/Alice \(ty\) · správce/]);
  await aliceGroup.getByRole('button', { name: 'Vytvořit pozvánku' }).click();
  const code = (await aliceGroup.getByTestId('invite-code').textContent())!.trim();
  expect(code).toMatch(/^[0-9a-f]{32}$/);

  // Bob: a wrong code is refused, the right one lets him in.
  await bob.page.getByRole('link', { name: 'Skupina' }).click();
  await bob.page.getByLabel('Připojit se kódem pozvánky').fill('0'.repeat(32));
  await bob.page.getByRole('button', { name: 'Připojit se' }).click();
  await expect(bob.page.getByRole('alert')).toContainText('Kód je neplatný nebo vypršel');
  await expect(bob.page.getByRole('region', { name: 'Skupina Parta' })).toHaveCount(0);
  await bob.page.getByLabel('Připojit se kódem pozvánky').fill(`  ${code.toUpperCase()} `);
  await bob.page.getByRole('button', { name: 'Připojit se' }).click();
  const bobGroup = bob.page.getByRole('region', { name: 'Skupina Parta' });
  await expect(bobGroup.getByRole('list', { name: 'Členové' }).getByRole('listitem')).toHaveText([/Alice · správce/, /Bob \(ty\)/]);
  await expect(bobGroup.getByRole('button', { name: 'Vytvořit pozvánku' })).toHaveCount(0);

  // Sharing is off by default: Bob sees nothing of Alice's.
  const bobFeed = bob.page.getByRole('list', { name: 'Tréninky ostatních' });
  await expect(bob.page.getByText('Zatím tu nic není.')).toBeVisible();

  // Alice opts in: her completed workout appears for Bob.
  await alice.page.getByRole('checkbox').check();
  await expect(alice.page.getByRole('checkbox')).toBeChecked();
  await bob.page.reload();
  await expect(bobFeed.getByRole('listitem').first()).toContainText('Alice');
  await expect(bobFeed.getByRole('listitem').first()).toContainText('Trénink A');
  await bobFeed.locator('summary').first().click();
  await expect(bobFeed).toContainText('Low Incline Dumbbell Press');
  await expect(bobFeed).toContainText('nejvíc 20 × 8');
  expect(await bob.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // Alice sees no feed entries of her own and none from Bob (he is not sharing).
  await alice.page.reload();
  await expect(alice.page.getByText('Zatím tu nic není.')).toBeVisible();
  await expect(aliceGroup.getByRole('list', { name: 'Členové' }).getByRole('listitem')).toHaveCount(2);

  // Revoking is immediate.
  await alice.page.getByRole('checkbox').uncheck();
  await expect(alice.page.getByRole('checkbox')).not.toBeChecked();
  await bob.page.reload();
  await expect(bob.page.getByText('Zatím tu nic není.')).toBeVisible();

  // The owner removes Bob: the group is gone for him.
  await alice.page.getByRole('checkbox').check();
  await expect(alice.page.getByRole('checkbox')).toBeChecked();
  await aliceGroup.getByRole('button', { name: 'Odebrat člena Bob' }).click();
  await expect(aliceGroup.getByRole('list', { name: 'Členové' }).getByRole('listitem')).toHaveCount(1);
  await bob.page.reload();
  await expect(bob.page.getByText('Zatím nejsi v žádné skupině.')).toBeVisible();
  await expect(bob.page.getByRole('list', { name: 'Tréninky ostatních' })).toHaveCount(0);

  // The same code still works until it expires; a member can leave on their own.
  await bob.page.getByLabel('Připojit se kódem pozvánky').fill(code);
  await bob.page.getByRole('button', { name: 'Připojit se' }).click();
  await expect(bobGroup).toBeVisible();
  await bobGroup.getByRole('button', { name: 'Opustit skupinu' }).click();
  await bobGroup.getByRole('alertdialog').getByRole('button', { name: 'Opustit' }).click();
  await expect(bob.page.getByText('Zatím nejsi v žádné skupině.')).toBeVisible();
});

test('settings: rename, and delete the account for good', async ({ browser }) => {
  const { page, email } = await newUser(browser, 'Carol');

  await page.getByRole('link', { name: 'Nastavení' }).click();
  await expect(page.getByLabel('Jméno')).toHaveValue('Carol');
  await page.getByLabel('Jméno').fill('Karolína');
  await page.getByRole('button', { name: 'Uložit jméno' }).click();
  await expect(page.getByRole('button', { name: 'Uloženo' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Jméno')).toHaveValue('Karolína');

  await page.getByRole('button', { name: 'Chci smazat účet' }).click();
  const confirm = page.getByRole('button', { name: 'Smazat účet navždy' });
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Pro potvrzení napiš SMAZAT').fill('smazat');
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Pro potvrzení napiš SMAZAT').fill('SMAZAT');
  await confirm.click();

  await expect(page.getByRole('button', { name: 'Přihlásit se' })).toBeVisible();
  expect(await userCount(email)).toBe(0);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill(password);
  await page.getByRole('button', { name: 'Přihlásit se' }).click();
  await expect(page.getByRole('alert')).toHaveText('Nesprávný e-mail nebo heslo.');
});

test('forgotten password: manual reset script, then the member sets their own', async ({ browser }) => {
  const { page, email } = await newUser(browser, 'Dana');
  await page.getByRole('link', { name: 'Nastavení' }).click();
  await page.getByRole('button', { name: 'Odhlásit se' }).click();
  await expect(page.getByRole('button', { name: 'Přihlásit se' })).toBeVisible();

  // The administrator runs the script with the project's secret key (here: the local stack's).
  const status = JSON.parse(execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  const output = execFileSync('node', ['scripts/reset-password.mjs', email], {
    encoding: 'utf8',
    env: { ...process.env, SUPABASE_URL: status.API_URL, SUPABASE_SECRET_KEY: status.SECRET_KEY ?? status.SERVICE_ROLE_KEY },
  });
  const temporary = /Temporary password for .*: (\S+)/.exec(output)![1]!;

  const signIn = async (pass: string) => {
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Heslo').fill(pass);
    await page.getByRole('button', { name: 'Přihlásit se' }).click();
  };
  await signIn(password);
  await expect(page.getByRole('alert')).toHaveText('Nesprávný e-mail nebo heslo.');
  await signIn(temporary);
  await expect(page.getByTestId('next-day')).toBeVisible();

  await page.getByRole('link', { name: 'Nastavení' }).click();
  await expect(page.getByRole('button', { name: 'Změnit heslo' })).toBeDisabled();
  await page.getByLabel('Nové heslo').fill('my-own-new-password');
  await page.getByRole('button', { name: 'Změnit heslo' }).click();
  await expect(page.getByText('Heslo je změněné.')).toBeVisible();
  await page.getByRole('button', { name: 'Odhlásit se' }).click();
  await signIn('my-own-new-password');
  await expect(page.getByTestId('next-day')).toBeVisible();
});
