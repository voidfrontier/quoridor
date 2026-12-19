import { frames } from '../shared/replay';
import { library, removeRecording, type Recording } from './recordings';
import { actions, avatar, closeSheet, page, share, sheet, summary } from './replay-pages';
import { el, esc, toast } from './ui';

const modes = { quick: 'Quick Match', friends: 'Friends', bot: 'Vs Bot', hotseat: 'Pass & Play' };
export function showLibrary(watch: (item: Recording) => void) {
  const { root, close } = page(
    'archive',
    `<div class="screen">
    <header><button class="iconbtn" aria-label="Back">←</button><h2>🎬 Match Replays</h2></header>
    <p>Last 20 games on this device</p>
    <nav class="seg">${['All', 'Online', 'Local'].map((x) => `<button>${x}</button>`).join('')}</nav>
    <div class="replay-list"></div></div>`,
  );
  const back = () => {
    if (!closeSheet(root)) close();
  };
  root.querySelector('button')!.onclick = back;
  root.addEventListener('replay-back', back);
  root.onkeydown = (e) => {
    if (e.key === 'Escape') back();
  };
  const filters = [...root.querySelectorAll('nav button')];
  const list = root.querySelector<HTMLElement>('.replay-list')!;
  function render(filter: number) {
    filters.forEach((b, i) => {
      b.classList.toggle('on', i === filter);
      b.setAttribute('aria-pressed', String(i === filter));
    });
    list.replaceChildren();
    for (const item of library()) {
      const r = item.replay;
      const mode = r.info?.mode ?? (item.code ? 'quick' : undefined);
      const group = !mode ? 0 : mode === 'quick' || mode === 'friends' ? 1 : 2;
      if (filter && group !== filter) continue;
      const winner = frames(r).at(-1)?.winner;
      const title =
        winner == null
          ? 'Match'
          : item.seat == null
            ? '🏆 ' + r.names[winner]
            : item.seat === winner
              ? '🏆 Victory'
              : 'Defeat';
      const card = el(`<article class="card">
        <header><strong>${esc(title)}</strong><span class="tag">${mode ? modes[mode] : 'Unknown mode'}</span></header>
        <div class="lineup">${r.names.map((name, i) => `<span>${avatar(r, i)}${esc(name)}</span>`).join('')}</div>
        ${summary(r)}<time class="muted">${new Date(r.started).toLocaleString()}</time>
        <footer><button class="btn small entry">▶ Watch</button>
        ${item.code ? '<button class="btn small blue copy">Share</button>' : ''}
        <button class="btn small ghost more" aria-label="More options">•••</button></footer></article>`);
      card.querySelector<HTMLButtonElement>('.entry')!.onclick = () => watch(item);
      const copy = card.querySelector<HTMLButtonElement>('.copy');
      if (copy) copy.onclick = () => void share(item.code!);
      card.querySelector<HTMLButtonElement>('.more')!.onclick = () => {
        const menu = sheet(
          root,
          '<h2>Replay options</h2><div class="exports"></div><button class="btn small red">Delete from device</button>',
        );
        actions(menu.querySelector('.exports')!, item);
        menu.querySelector<HTMLButtonElement>('.red')!.onclick = () => {
          if (!confirm('Delete this device copy? Existing links will keep working until they expire.'))
            return;
          try {
            removeRecording(item);
            closeSheet(root);
            render(filter);
          } catch {
            toast('Could not delete this recording.');
          }
        };
      };
      list.append(card);
    }
    if (!list.children.length)
      list.append(
        el('<div class="card center">🎬 No matches here yet. Finish a game to save a replay.</div>'),
      );
  }
  filters.forEach((b, i) => b.addEventListener('click', () => render(i)));
  render(0);
}
