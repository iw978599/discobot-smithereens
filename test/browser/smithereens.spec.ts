import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const opened = async (page: Page) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(String(error))); page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('./'); await expect(page.locator('html')).toHaveAttribute('data-ready', 'true'); return errors;
};
const step = (page: Page, number: number) => page.getByRole('button', { name: new RegExp(`^Step ${number}, `) });
const beatOf = (page: Page) => page.locator('.steps button').evaluateAll(all => all.map(one => one.getAttribute('aria-label')).join('|'));
const wavIn = (path: string) => { const file = readFileSync(path); let peak = 0; for (let at = 44; at + 1 < file.length; at += 2) peak = Math.max(peak, Math.abs(file.readInt16LE(at))); return { seconds: file.readUInt32LE(40) / 4 / file.readUInt32LE(24), peak }; };

test('a break is smashed, changed by hand and taken away', async ({ page }, info) => {
  const outside: string[] = []; page.on('request', request => { if (!/^(http:\/\/127\.0\.0\.1:4240|data:|blob:)/.test(request.url())) outside.push(request.url()); });
  const errors = await opened(page), shot = (name: string) => page.screenshot({ path: info.outputPath(`${info.project.name}-${name}.png`), fullPage: true });
  await expect(page.getByRole('button', { name: /^Piece \d+, / })).toHaveCount(23); await expect(page.getByLabel('Tempo of the recording')).toHaveValue(/^9[56]/); await shot('first');
  const played = await beatOf(page);
  await page.getByRole('button', { name: 'Smash', exact: true }).click(); await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await expect.poll(() => beatOf(page)).not.toBe(played); await expect(page.locator('.head').first()).toHaveCSS('opacity', '1');
  const places = new Set<string>(); for (let look = 0; look < 6; look++) { places.add(await page.locator('.head').evaluateAll(all => all.map(one => (one as HTMLElement).style.left).join())); await page.waitForTimeout(120); } expect(places.size).toBeGreaterThan(3);
  await shot('smashed');
  // By hand: a step is chosen, and the piece pressed next goes there.
  await step(page, 3).click(); await page.getByRole('button', { name: /^Piece 2, / }).click(); await expect(step(page, 3)).toHaveAttribute('aria-label', /^Step 3, kick 2/); await expect(page.getByRole('button', { name: /^Piece 2, / })).toBeFocused();
  await page.getByRole('button', { name: 'Backwards' }).click(); await page.getByRole('button', { name: '3×' }).click(); await expect(step(page, 3)).toHaveAttribute('aria-label', 'Step 3, kick 2, backwards, 3 times'); await shot('step');
  const made = await beatOf(page);
  await page.getByRole('button', { name: 'Stop', exact: true }).click(); await page.waitForTimeout(400); await page.reload(); await expect(page.locator('html')).toHaveAttribute('data-ready', 'true'); await expect.poll(() => beatOf(page)).toBe(made);
  await page.getByRole('button', { name: 'As It Was Played' }).click(); await expect.poll(() => beatOf(page)).toBe(played); await page.getByRole('button', { name: 'Undo' }).click(); await expect.poll(() => beatOf(page)).toBe(made);
  const [beat] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save the Beat' }).click()]), sound = wavIn((await beat.path())!); expect(sound.seconds).toBeCloseTo(32 * 15 / 95.9, 1); expect(sound.peak).toBeGreaterThan(25000);
  const [pieces] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save the Pieces' }).click()]); expect(readFileSync((await pieces.path())!).toString('latin1', 0, 2)).toBe('PK');
  const [project] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as a Discobot Project' }).click()]), file = JSON.parse(readFileSync((await project.path())!, 'utf8')); expect(file.format).toBe('discobot-project'); expect(file.samples.length).toBeGreaterThan(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); expect(outside).toEqual([]); expect(errors).toEqual([]);
});

test('cracks are added, moved and mended, and other recordings opened', async ({ page }, info) => {
  const errors = await opened(page), pieces = page.getByRole('button', { name: /^Piece \d+, / });
  await page.getByRole('button', { name: 'Add a Crack' }).click(); const box = (await pieces.nth(0).boundingBox())!; await pieces.nth(0).click({ position: { x: box.width / 2, y: 20 } }); await expect(pieces).toHaveCount(24);
  const edge = page.getByRole('slider', { name: 'Crack before piece 2', exact: true }), was = Number(await edge.getAttribute('aria-valuenow')); await edge.focus(); await page.keyboard.press('ArrowRight'); await expect.poll(async () => Number(await edge.getAttribute('aria-valuenow'))).toBe(was + 2);
  await edge.scrollIntoViewIfNeeded(); const at = (await edge.boundingBox())!; await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2); await page.mouse.down(); await page.mouse.move(at.x + at.width / 2 - 10, at.y + 20, { steps: 4 }); await page.mouse.up(); await expect.poll(async () => Number(await edge.getAttribute('aria-valuenow'))).toBeLessThan(was);
  await page.getByRole('button', { name: 'Mend' }).click(); await expect(pieces).toHaveCount(23);
  await page.getByRole('button', { name: 'Rattling Machine' }).click(); await expect(page.locator('html')).toHaveAttribute('data-open', 'machine'); await expect(pieces).toHaveCount(20); await page.screenshot({ path: info.outputPath(`${info.project.name}-machine.png`), fullPage: true });
  // A file of the player's own: four clicks at 120, kept over a reload.
  const rate = 22050, frames = rate * 2, wav = Buffer.alloc(44 + frames * 2); wav.write('RIFF', 0); wav.writeUInt32LE(36 + frames * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(frames * 2, 40);
  for (let frame = 0; frame < frames; frame++) { const since = frame % (rate / 2); wav.writeInt16LE(Math.round(20000 * Math.exp(-since / 900) * Math.sin(since * 0.9)), 44 + frame * 2); }
  await page.locator('#file').setInputFiles({ name: 'four clicks.wav', mimeType: 'audio/wav', buffer: wav }); await expect(page.getByRole('heading', { name: 'four clicks' })).toBeVisible(); await expect(pieces).toHaveCount(4);
  await page.waitForTimeout(500); await page.reload(); await expect(page.getByRole('heading', { name: 'four clicks' })).toBeVisible();
  await page.locator('#file').setInputFiles({ name: 'words.wav', mimeType: 'audio/wav', buffer: Buffer.from('not a sound') }); await expect(page.getByRole('status')).toContainText('could not be read');
  expect(errors).toEqual([]);
});
