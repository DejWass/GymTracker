import { expect, test } from '@playwright/test';

// Requires the local Supabase stack (npm run db:start) and .env.local (npm run env:local).
const unique = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
const password = 'correct-horse-battery';

test('sign up, see the seeded plan, sign out and sign back in', async ({ page }) => {
  const email = unique();

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Full Body Club' })).toBeVisible();
  await page.getByRole('link', { name: 'Zaregistruj se' }).click();

  await page.getByLabel('Jméno').fill('Tester');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill(password);
  await page.getByRole('button', { name: 'Zaregistrovat se' }).click();

  // New user: default plan is seeded, rotation starts with A.
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');
  await expect(page.getByText('Zatím žádný dokončený trénink.')).toBeVisible();
  const list = page.getByRole('list');
  await expect(list.getByRole('listitem')).toHaveCount(10);
  await expect(list.getByText('Low Incline Dumbbell Press')).toBeVisible();
  await expect(list.getByText('Hammer Strength Incline Fly')).toBeVisible();

  await page.getByRole('button', { name: /^B/ }).click();
  await expect(list.getByRole('listitem')).toHaveCount(9);
  await expect(list.getByText('Standing Calf Raise')).toBeVisible();

  // No horizontal overflow on a phone-sized viewport.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Session survives a reload.
  await page.reload();
  await expect(page.getByTestId('next-day')).toBeVisible();

  await page.getByRole('link', { name: 'Nastavení' }).click();
  await page.getByRole('button', { name: 'Odhlásit se' }).click();
  await expect(page.getByRole('button', { name: 'Přihlásit se' })).toBeVisible();

  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill('wrong-password');
  await page.getByRole('button', { name: 'Přihlásit se' }).click();
  await expect(page.getByRole('alert')).toHaveText('Nesprávný e-mail nebo heslo.');

  await page.getByLabel('Heslo').fill(password);
  await page.getByRole('button', { name: 'Přihlásit se' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');
});

test('layout fits a 320px wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/#/registrace');
  await expect(page.getByRole('button', { name: 'Zaregistrovat se' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
