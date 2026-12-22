import { afterEach, expect, it, vi } from 'vitest';
import { QueueNotice, telegramEnabled } from '../src/server/telegram';

const env = {
  TELEGRAM_ENABLED: 'true',
  TELEGRAM_CHAT_ID: '123',
  TELEGRAM_BOT_TOKEN: 'fake',
  TELEGRAM_SITE_URL: 'https://game.example',
};
const player = { name: 'A' };
const ok = () => Response.json({ result: { message_id: 17 } });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('requires opt-in and both secrets, and ignores a GM alone', async () => {
  expect(telegramEnabled(env)).toBe(true);
  for (const key of Object.keys(env)) expect(telegramEnabled({ ...env, [key]: undefined })).toBe(false);
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  await new QueueNotice(env).update(2, [{ ...player, gm: true }], vi.fn());
  expect(send).not.toHaveBeenCalled();
});

it('coalesces changes while sending and replaces Quick Match with Spectate', async () => {
  const send = vi.fn().mockImplementation(ok);
  vi.stubGlobal('fetch', send);
  const notice = new QueueNotice(env);
  const save = vi.fn();
  const first = notice.update(4, [{ ...player, battle: true }], save);
  void notice.update(4, [player, player], save);
  void notice.update(4, [player, player, player, player], save, 'ABCDEF');
  await first;
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0][1].body).toContain('?quick=4&battle=1');
  expect(send.mock.calls[0][1].body).not.toContain('copy_text');
  expect(send.mock.calls[1][0]).toMatch(/editMessageText$/);
  expect(JSON.parse(send.mock.calls[1][1].body).message_id).toBe(17);
  expect(send.mock.calls[1][1].body).toContain('?room=ABCDEF&watch=1');
  const matched = JSON.parse(send.mock.calls[1][1].body);
  expect(matched.text).toContain('Room code: ABCDEF');
  expect(matched.reply_markup.inline_keyboard).toEqual([
    [
      { text: 'Spectate', url: 'https://game.example/?room=ABCDEF&watch=1' },
      { text: 'Copy Code', copy_text: { text: 'ABCDEF' } },
    ],
  ]);
  expect(save).not.toHaveBeenCalled();
});

it('deduplicates queue snapshots and edits the saved message after hibernation', async () => {
  const send = vi.fn().mockImplementation(ok);
  vi.stubGlobal('fetch', send);
  const notice = new QueueNotice(env);
  const save = vi.fn();
  await notice.update(4, [player], save);
  await notice.update(4, [player], save);
  await notice.update(4, [player, player], save);
  expect(save).toHaveBeenCalledWith(17);
  await new QueueNotice(env, 17).update(4, [], save);
  expect(send).toHaveBeenCalledTimes(3);
  expect(send.mock.calls[1][1].body).toContain('2/4');
  expect(JSON.parse(send.mock.calls[2][1].body).reply_markup.inline_keyboard).toEqual([]);
});

it('contains network failures without logging credentials', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fake')));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await new QueueNotice(env).update(2, [player], vi.fn());
  expect(warn).toHaveBeenCalledWith('Telegram queue notification failed');
});
