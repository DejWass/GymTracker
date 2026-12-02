import { expect, test } from '@playwright/test';

// Runs against the production build (vite preview), because the dev server has no service worker.
test.use({ baseURL: 'http://127.0.0.1:4173' });

test('installable, and starts offline after the first visit', async ({ page, context, request }) => {
  // Manifest and icons the home-screen install needs.
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'Full Body Club', display: 'standalone', start_url: './', scope: './', lang: 'cs' });
  expect(manifest.icons.map((i: { sizes: string; purpose?: string }) => `${i.sizes}${i.purpose ? ` ${i.purpose}` : ''}`)).toEqual([
    '192x192',
    '512x512',
    '512x512 maskable',
  ]);
  for (const icon of [...manifest.icons.map((i: { src: string }) => i.src), 'apple-touch-icon.png']) {
    const response = await request.get(`/${icon}`);
    expect(response.status(), icon).toBe(200);
    expect(response.headers()['content-type']).toBe('image/png');
  }

  // First visit online: sign up and let the service worker take over.
  const email = `e2e-pwa-${Date.now()}@example.test`;
  await page.goto('/#/registrace');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', './apple-touch-icon.png');
  await page.getByLabel('Jméno').fill('Offline');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Heslo').fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Zaregistrovat se' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null || caches.keys().then((k) => k.length > 0))).toBe(true);

  // Only the app shell is cached: nothing from the API or auth.
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const entry of await (await caches.open(name)).keys()) urls.push(entry.url);
    }
    return urls;
  });
  expect(cached.length).toBeGreaterThan(3);
  expect(cached.filter((url) => !url.startsWith('http://127.0.0.1:4173/'))).toEqual([]);
  expect(cached.filter((url) => /rest\/v1|auth\/v1|supabase/.test(url))).toEqual([]);

  // Cold start without a connection: the shell loads from the cache, data from the phone.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Full Body Club' })).toBeVisible();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink A');

  // A whole workout offline, across another reload.
  await page.getByRole('button', { name: 'Začít trénink A' }).click();
  const press = page.getByRole('region', { name: 'Low Incline Dumbbell Press' });
  await press.getByLabel('Váha, série 1').fill('20');
  await press.getByLabel('Opakování, série 1').fill('8');
  await press.getByRole('button', { name: 'Hotovo, série 1' }).click();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 1 z 30 sérií');
  // The write to the phone takes a few milliseconds; reload only once it has landed.
  await expect(page.getByTestId('progress')).toHaveAttribute('data-saved', 'true');
  await page.reload();
  await expect(page.getByTestId('progress')).toHaveText('Hotovo 1 z 30 sérií');
  await page.getByRole('button', { name: 'Dokončit trénink' }).click();
  await page.getByRole('button', { name: 'Přesto dokončit' }).click();
  await expect(page.getByTestId('next-day')).toHaveText('Trénink B');
  const sync = page.getByRole('region', { name: 'Synchronizace' });
  await expect(sync).toContainText('Čeká na odeslání: 1');

  await context.setOffline(false);
  await expect(sync).toHaveCount(0, { timeout: 15_000 });
});
