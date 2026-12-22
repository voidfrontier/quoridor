export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_ENABLED?: string;
  TELEGRAM_SITE_URL?: string;
}

export interface QueuePlayer {
  name: string;
  gm?: boolean;
  battle?: boolean;
  telegramId?: number;
}

type Update = { text: string; button?: string; url?: string; roomCode?: string };

export function telegramEnabled(env: TelegramEnv) {
  return !!(
    env.TELEGRAM_ENABLED === 'true' &&
    env.TELEGRAM_BOT_TOKEN &&
    env.TELEGRAM_CHAT_ID &&
    env.TELEGRAM_SITE_URL?.startsWith('https://')
  );
}

// One session per queue. Keep only the latest edit while Telegram is busy.
export class QueueNotice {
  private current?: Update;
  private busy = false;
  private save?: (id: number) => void;
  private failed = false;

  constructor(
    private env: TelegramEnv,
    private id?: number,
  ) {}

  async update(size: number, players: QueuePlayer[], save: (id: number) => void, code?: string) {
    const first = players[0];
    const waiting = !code && players.some((p) => !p.gm);
    if (!waiting && !this.id && !this.busy) return;
    const mode = size === 2 ? 'Classic 1v1' : first?.battle ? '2v2 Team Battle' : 'Free For All';
    const site = this.env.TELEGRAM_SITE_URL;
    const names = players
      .slice(0, size)
      .map((p) => p.name.replace(/[\r\n]/g, ' '))
      .join(', ');
    this.save = waiting ? save : undefined;
    if (this.id) this.save?.(this.id);
    const next: Update = code
      ? {
          text: `🟢 Matched · ${mode}\n${names}\nRoom code: ${code}`,
          roomCode: code,
          button: 'Spectate',
          url: `${site}/?room=${encodeURIComponent(code)}&watch=1`,
        }
      : waiting
        ? {
            text: `🟡 Quick Match · ${mode}\n${players.length}/${size} · ${names}`,
            button: '⚡ Quick Match',
            url: `${site}/?quick=${size}${first?.battle ? '&battle=1' : ''}`,
          }
        : { text: '🔴 Quick Match · Pencarian selesai tanpa pertandingan' };
    if (this.failed || (next.text === this.current?.text && next.url === this.current?.url)) return;
    this.current = next;
    if (this.busy) return;
    this.busy = true;
    try {
      let sent: Update;
      do {
        sent = this.current;
        const method = this.id ? 'editMessageText' : 'sendMessage';
        const response = await fetch(`https://api.telegram.org/bot${this.env.TELEGRAM_BOT_TOKEN}/${method}`, {
          method: 'POST',
          signal: AbortSignal.timeout(3000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: this.env.TELEGRAM_CHAT_ID,
            message_id: this.id,
            text: sent.text,
            link_preview_options: { is_disabled: true },
            reply_markup: {
              inline_keyboard: sent.url
                ? [
                    [
                      { text: sent.button, url: sent.url },
                      ...(sent.roomCode ? [{ text: 'Copy Code', copy_text: { text: sent.roomCode } }] : []),
                    ],
                  ]
                : [],
            },
          }),
        });
        if (!response.ok) throw new Error();
        const data = (await response.json()) as { result?: { message_id?: number } };
        this.id = data.result?.message_id;
        if (!this.id) throw new Error();
        this.save?.(this.id);
      } while (this.current !== sent);
    } catch {
      // Never log a fetch error containing the bot token.
      this.failed = !this.id;
      console.warn('Telegram queue notification failed');
    } finally {
      this.busy = false;
    }
  }
}
