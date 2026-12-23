import type { HallOfFame, Honoree } from '../shared/hall';
import { pawnSvg } from './game/looks';
import { el, esc } from './ui';
import './hall.css';

function player(entry: Honoree | null, title: string, color: string, format: (n: number) => string) {
  if (!entry) return '';
  const avatar = pawnSvg(color, entry.outfit.hat, { tight: true, wear: entry.outfit });
  return `<article>${avatar}<strong title="${esc(entry.name)}">${esc(entry.name)}</strong>
    <small>${title}</small><b>${format(entry.value)}</b></article>`;
}

export function mountHall(menu: HTMLElement) {
  const hall = el('<section class="hall" aria-label="Hall of Fame"></section>');
  menu.append(hall);
  const controller = new AbortController();
  async function load() {
    try {
      const response = await fetch('/api/hall-of-fame', { signal: controller.signal });
      if (!response.ok) return;
      const { champion, level, streak }: HallOfFame = await response.json();
      const cards = player(champion, 'Champion', '#ffc93c', n => n.toLocaleString('en-US') + ' Elo')
        + player(level, 'Online Level', '#3ec1ff', n => 'Lv. ' + n)
        + player(streak, 'Online Streak', '#ff777e', n => n === 1 ? '1 day' : n + ' days');
      if (cards) hall.innerHTML = `<h2>Hall of Fame</h2><div>${cards}</div>`;
    } catch { /* Optional public rankings are unavailable offline. */ }
  }
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    void load();
  }, { root: menu, rootMargin: '0px 0px 64px' });
  observer.observe(hall);
  return () => { observer.disconnect(); controller.abort(); };
}
