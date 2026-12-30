import { expect, test } from '@playwright/test';

const password = 'green lamp river seven';

test('sign up, create a link, open it, see the click, delete the account', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.getByLabel('Email').fill('maria@example.com');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'My links' })).toBeVisible();

  await page.getByLabel('Destination').fill('https://example.com/shoes');
  await page.getByLabel('Custom name (optional)').fill('my-shoes');
  await page.getByRole('button', { name: 'Create link' }).click();

  // Checks our answer, not the other website, which may be slow or offline.
  const answer = context.waitForEvent('response', (response) =>
    response.url().endsWith('/my-shoes'),
  );
  await page.getByRole('link', { name: 'my-shoes', exact: true }).click();
  expect((await answer).status()).toBe(302);
  expect((await answer).headers()['location']).toBe('https://example.com/shoes');

  await page.getByRole('button', { name: 'Pause my-shoes' }).click();
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  const visitor = await context.newPage();
  expect((await visitor.goto('http://go.localhost:8082/my-shoes'))?.status()).toBe(404);
  await visitor.close();
  await page.getByRole('button', { name: 'Resume my-shoes' }).click();
  await page.getByLabel('Search by name or destination').fill('nothing');
  await expect(page.getByText('No links match')).toBeVisible();
  await page.getByLabel('Search by name or destination').fill('SHOES');

  // The click travels through the queue and the worker first. It is a "Bot", because a test
  // browser without a window says so in its name.
  await page.getByRole('link', { name: 'Statistics for my-shoes' }).click();
  await expect(async () => {
    await page.reload();
    await expect(page.getByText('Bot', { exact: true }).first()).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });

  await page.getByRole('link', { name: 'Back to my links' }).click();
  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.getByLabel('Your password').fill(password);
  await page.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  expect((await page.goto('http://go.localhost:8082/my-shoes'))?.status()).toBe(410);
});
