import type { HallOfFame, Honoree } from '../shared/hall';
import { pawnSvg } from './game/looks';
import { hallHeaders } from './hall-access';
import { guest } from './guest';
import { renderCard, themes, type Category } from './hall-card';
import { el, esc } from './ui';
import './hall.css';

function player(key: Category, entry: Honoree | null, format: (n: number) => string) {
  if (!entry) return '';
  const { color, title } = themes[key];
  const avatar = pawnSvg(color, entry.outfit.hat, { tight: true, wear: entry.outfit });
  return `<button type="button" data-card="${key}" aria-haspopup="dialog">${avatar}
    <strong title="${esc(entry.name)}">${esc(entry.name)}</strong>
    <small>${title}</small><b>${format(entry.value)}</b></button>`;
}

// Keep up to three fresher card results while the browser serves an older public snapshot.
const recent = new Map<Category, { entry: Honoree | null; now: number }>();

function preview(key: Category, update: (entry: Honoree | null) => void) {
  const dialog = el<HTMLDialogElement>(`<dialog class="hall-preview" aria-label="Hall of Fame card">
    <button class="iconbtn" aria-label="Close">×</button>
    <img hidden alt="">
    <p role="status">Preparing card…</p>
    <div hidden><button class="btn">Share</button><a class="btn blue">Download</a></div>
  </dialog>`);
  const status = dialog.querySelector('p')!;
  const image = dialog.querySelector('img')!;
  const actions = dialog.querySelector('div')!;
  const download = actions.querySelector('a')!;
  const share = actions.querySelector('button')!;
  const controller = new AbortController();
  dialog.querySelector('button')!.onclick = () => dialog.close();
  dialog.onclose = () => {
    controller.abort();
    if (image.src) URL.revokeObjectURL(image.src);
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();

  async function prepare() {
    // Recheck the live winner and ownership outside the public 15-minute cache.
    const pid = guest().id;
    const params = new URLSearchParams({ card: key, pid });
    const response = await fetch('/api/hall-of-fame?' + params, { headers: hallHeaders(pid), signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw new Error('Card unavailable');
    const { entry, now }: { entry: Honoree | null; now: number } = await response.json();
    if (!dialog.open) return;
    recent.set(key, { entry, now });
    update(entry);
    if (!entry) {
      status.textContent = 'No current leader for this category.';
      return;
    }
    const file = await renderCard(key, entry, now);
    if (!dialog.open) return;
    image.alt = `${entry.name}, #1 ${themes[key].title}, ${entry.value}`;
    image.src = URL.createObjectURL(file);
    image.hidden = true;
    await image.decode();
    image.hidden = false;
    status.textContent = '';
    if (!entry.mine) return;
    download.href = image.src;
    download.download = file.name;
    actions.hidden = false;
    const data = { files: [file], title: 'Quoridor Party · ' + themes[key].title };
    share.hidden = !navigator.canShare?.(data);
    share.onclick = async () => {
      share.disabled = true;
      try {
        await navigator.share(data);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          status.textContent = 'Sharing unavailable. Download the image instead.';
        }
      } finally {
        share.disabled = false;
      }
    };
  }
  void prepare().catch(() => { status.textContent = 'Could not load this card. Please try again.'; });
  return dialog;
}

export function mountHall(menu: HTMLElement) {
  const hall = el('<section class="hall" aria-label="Hall of Fame"></section>');
  menu.append(hall);
  let dialog: HTMLDialogElement | undefined;
  let winners: HallOfFame;
  function draw() {
    const { champion, level, streak } = winners;
    const cards = player('champion', champion, n => n.toLocaleString('en-US') + ' Elo')
      + player('level', level, n => 'Lv. ' + n)
      + player('streak', streak, n => n === 1 ? '1 day' : n + ' days');
    hall.innerHTML = cards ? `<h2>Hall of Fame</h2><div>${cards}</div>` : '';
  }
  hall.onclick = event => {
    const key = (event.target as Element).closest('button')?.dataset.card as Category | undefined;
    if (key && !dialog?.open) dialog = preview(key, entry => {
      winners[key] = entry;
      draw();
    });
  };
  const controller = new AbortController();
  async function load() {
    try {
      const response = await fetch('/api/hall-of-fame', { signal: controller.signal });
      if (!response.ok) return;
      winners = await response.json();
      const snapshot = Number(response.headers.get('X-Hall-At'));
      for (const [key, result] of recent) {
        if (result.now > snapshot) winners[key] = result.entry;
        else recent.delete(key);
      }
      draw();
    } catch { /* Optional public rankings are unavailable offline. */ }
  }
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    void load();
  }, { root: menu, rootMargin: '0px 0px 64px' });
  observer.observe(hall);
  return () => { observer.disconnect(); controller.abort(); dialog?.close(); };
}
