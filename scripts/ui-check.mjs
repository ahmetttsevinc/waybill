// Browser walkthrough of the demo, against a running build: `npm run build && npm run preview`, then `npm run check:ui`.
// The scenarios are independent (each has its own browser context), so they run side by side.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (path, opts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, ...opts });
  const p = await ctx.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(String(e)));
  await p.goto(BASE + path); return p;
};
const inbox = async (id) => { const p = await open(`/app/inbox/${id}`); await p.waitForSelector('.request', { timeout: 20000 }); return p; };
const verdict = (p, text) => p.locator('.verdict h2', { hasText: text }).first().waitFor({ timeout: 8000 });
const button = (p, name) => p.getByRole('button', { name, exact: true });

const scenarios = {
  async 'book a clean truck, and it survives a reload'() {
    const p = await inbox('email-01'); await button(p, 'Book this truck').click(); await verdict(p, 'Booked as HB-2027-0036');
    await p.reload(); await verdict(p, 'Booked as HB-2027-0036');
    await p.getByRole('link', { name: 'Bookings' }).click(); await p.locator('.chip.green', { hasText: 'HB-2027-0036' }).waitFor(); return p;
  },
  async 'timeout after saving books one truck'() {
    const p = await inbox('email-12'); await button(p, 'Demo tools').click(); await p.getByRole('button', { name: /Time out after saving/ }).click(); await p.keyboard.press('Escape');
    await button(p, 'Book this truck').click(); await verdict(p, 'Booked as HB-2027-0036'); await p.locator('.history', { hasText: 'saved despite the 503' }).waitFor(); return p;
  },
  async 'a warning needs the tick'() {
    const p = await inbox('email-03'); assert(await button(p, 'Book this truck').isDisabled()); await p.locator('.tick input').check(); await button(p, 'Book this truck').click(); await verdict(p, 'Booked as'); return p;
  },
  async 'blocked requests have no way to book or edit'() {
    const p = await inbox('email-06'); await verdict(p, 'Stopped'); assert.equal(await button(p, 'Book this truck').count(), 0); assert.equal(await p.getByRole('button', { name: /details/ }).count(), 0); return p;
  },
  async 'missing details can be filled in'() {
    const p = await inbox('email-05'); await verdict(p, 'Ask the customer first'); await button(p, 'Fill in details').click();
    await p.getByLabel('Delivery date').fill('2027-01-14'); await p.getByLabel('Weight').fill('4.950'); await button(p, 'Save and check again').click(); await verdict(p, 'Check this before booking'); await p.getByText('4,950 kg', { exact: true }).waitFor(); return p;
  },
  async "don't book, then reopen, then reset"() {
    const p = await inbox('email-09'); await button(p, "Don't book").click(); await button(p, 'Mark as not booked').click(); await verdict(p, 'Marked as not booked');
    await p.getByPlaceholder('The customer called back').fill('Still needed'); await button(p, 'Reopen').click(); await verdict(p, 'Ready to book');
    await button(p, 'Demo tools').click(); await button(p, 'Start the morning again').click(); await p.waitForSelector('.reading'); await verdict(p, 'Ready to book'); assert.equal(await p.locator('.history').count(), 0); return p;
  },
  async 'overview counts, and J moves through the inbox'() {
    const p = await open('/app'); await p.waitForSelector('.copies', { timeout: 20000 }); assert.deepEqual(await p.locator('.copies strong').allTextContents(), ['5', '3', '3', '0', '2']);
    await p.locator('.copies .pink a').click(); await p.waitForSelector('.request'); const a = p.url(); await p.keyboard.press('j'); await p.waitForFunction((u) => location.href !== u, a); return p;
  },
  async 'rule tester and timeout comparison'() {
    const p = await open('/'); await p.locator('.range input').fill('24100'); await p.locator('.verdict-card h3', { hasText: 'Stopped' }).waitFor();
    await button(p, 'Time out after saving').click(); await p.getByText('2 trucks on the way, 1 ordered').waitFor({ timeout: 15000 }); await p.getByText('One truck, as ordered').waitFor({ timeout: 15000 }); return p;
  },
  async 'a lucky retry is not shown as a good result, and a refusal is safe for both'() {
    const p = await open('/'); const blind = p.locator('.lane').first(), safe = p.locator('.lane').last();
    const outcome = async (lane, tone, title, steps) => {
      await lane.locator(`.result.${tone}`, { hasText: title }).waitFor({ timeout: 15000 });
      assert.equal(await lane.locator('.trucks img').count(), 1); assert.deepEqual(await lane.locator('li strong').allTextContents(), steps);
    };
    await button(p, 'Time out before saving').click();
    await outcome(blind, 'manila', 'One truck, by luck', ['Send booking', 'Send booking']);
    await outcome(safe, 'green', 'Checked first, then sent again', ['Look up this truck', 'Send booking', 'Look up this truck', 'Send booking']);
    await button(p, 'Refuse: too many requests').click();
    await outcome(blind, 'green', 'both are safe here', ['Send booking', 'Send booking', 'Send booking']);
    await outcome(safe, 'green', 'waits as asked', ['Look up this truck', 'Send booking', 'Wait 1 second', 'Send booking']); return p;
  },
  async 'hero unfolds, and links open the demo'() {
    const p = await open('/', { reducedMotion: 'reduce' }); await button(p, 'Unfold the truck').click(); await button(p, 'Fold it back').waitFor(); await p.getByRole('link', { name: 'Open the demo' }).first().click(); await p.waitForSelector('.copies', { timeout: 20000 }); return p;
  },
  async 'no sideways scroll on a phone'() {
    const p = await open('/', { viewport: { width: 360, height: 740 } });
    for (const path of ['/', '/app', '/app/inbox/email-03', '/app/bookings', '/app/activity']) { await p.goto(BASE + path); await p.waitForSelector(path === '/' ? 'h1' : '.page, .detail', { timeout: 20000 }); assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path); } return p;
  },
};
const results = await Promise.allSettled(Object.entries(scenarios).map(async ([name, f]) => { const p = await f(); assert.deepEqual(p.errors, [], name); }));
Object.keys(scenarios).forEach((n, i) => console.log(results[i].status === 'fulfilled' ? 'pass ' : 'FAIL ', n, results[i].status === 'rejected' ? `\n      ${String(results[i].reason).slice(0, 400)}` : ''));
await browser.close();
process.exit(results.some((r) => r.status === 'rejected') ? 1 : 0);
