// FLOWS.md › 1. Sign in and out: the first sign-in, and changing your profile in the account menu. Newcomers and saving need the fake
// Supabase, so a deployment runs none of this file: its test account already has a profile.

import type { Page } from '@playwright/test';
import { test, expect, ON_FAKE_SUPABASE, openAccount, sessionCookies } from './support/test';

test.skip(!ON_FAKE_SUPABASE, 'needs people the tests can change');

/** Signed in as someone, with the profile saved for real (every other /api call stays faked). */
async function openAs(page: Page, baseURL: string, email: string) {
  await page.context().addCookies((await sessionCookies(email, 'e2e-password')).map(c => ({ ...c, url: baseURL })));
  await page.route('**/api/profile', r => r.continue());
  await page.goto('/');
}

test.use({ signedIn: false });

test('first sign-in: name, tenor and a lesson, then the app in written tenor keys', async ({ page, baseURL }) => {
  await openAs(page, baseURL!, 'new1@example.com');
  await expect(page.getByRole('heading', { name: 'Welcome to Blue Bridge' })).toBeVisible();
  await page.getByLabel('Name').fill('Theo');
  await page.getByText('Tenor').click();
  await page.getByLabel('Lesson day').selectOption('Tuesday');
  await page.getByLabel('Time', { exact: true }).fill('18:30');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();

  await openAccount(page);
  await expect(page.getByLabel('Name')).toHaveValue('Theo');
  await expect(page.getByLabel('Tenor')).toBeChecked();
  await expect(page.getByLabel('Lesson day')).toHaveValue('2');
  await expect(page.getByLabel('Time', { exact: true })).toHaveValue('18:30');
  await page.keyboard.press('Escape');

  await page.goto('/?view=foundations');
  await expect(page.getByRole('group', { name: 'Key (Bb tenor)' })).toBeVisible();
});

test('the saxophone has to be chosen; no lessons is fine; keyboard only', async ({ page, baseURL }) => {
  await openAs(page, baseURL!, 'new2@example.com');
  await expect(page.getByLabel('Lesson day')).toHaveValue('');
  await expect(page.getByLabel('Time', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('Choose your saxophone.')).toBeVisible();
  await page.getByLabel('Name').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(page.getByLabel('Alto')).toBeChecked();
  await page.getByLabel('Name').press('Enter');
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
});

test('saving fails: the form keeps what you typed and says so', async ({ page, baseURL }) => {
  await openAs(page, baseURL!, 'new3@example.com');
  await page.unroute('**/api/profile');
  await page.route('**/api/profile', r => r.fulfill({ status: 500, json: { error: "Couldn't save. Try again." } }));
  await page.getByLabel('Name').fill('Theo');
  await page.getByText('Alto').click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText("Couldn't save. Try again.")).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('Theo');
  await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled();
});

test('changing the lesson and the saxophone later; the old plan goes, friends cannot add tunes', async ({ page, baseURL }) => {
  await openAs(page, baseURL!, 'new4@example.com');
  await page.getByText('Alto').click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  const plans = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('jazz-coach:brief:')).length);
  await page.evaluate(() => {
    const id = '00000000-0000-4000-8000-0000000000f4';
    localStorage.setItem(`person:${id}:jazz-coach:brief:2020-01-01`, '{}');
  });
  await openAccount(page);
  await page.getByText('Tenor').click();
  await expect(page.getByText('Saving makes a new plan for today.')).toBeVisible();
  await page.getByLabel('Lesson day').selectOption('Saturday');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(plans).toBe(0);
  await page.goto('/?view=tunes');
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add from YouTube' })).toHaveCount(0);
});
