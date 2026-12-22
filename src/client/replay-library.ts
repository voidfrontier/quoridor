import { won } from '../shared/rules';
import { frames } from '../shared/replay';
import { gallery, managedReplays, publicationButton } from './community';
import { library, removeRecording, type Recording } from './recordings';
import { avatar, page, share, summary } from './replay-pages';
import { el, esc, toast } from './ui';

const modes = { quick: 'Quick Match', friends: 'Friends', bot: 'Vs Bot', hotseat: 'Pass & Play' };
export function showLibrary(watch: (item: Recording) => void) {
  const { root, close } = page(
    'archive',
    `<div class="screen">
    <header><button class="iconbtn" aria-label="Back">←</button><h2>🎬 Match Replays</h2></header>
    <nav class="seg tabs"><button>My Replays</button><button>Community Replays</button></nav>
    <p>Last 20 games on this device</p>
    <nav class="seg">${['All', 'Online', 'Local'].map((x) => `<button>${x}</button>`).join('')}</nav>
    <div class="replay-list"></div></div>`,
  );
  const back = close;
  root.querySelector('button')!.onclick = back;
  root.addEventListener('replay-back', back);
  root.onkeydown = (e) => {
    if (e.key === 'Escape') back();
  };
  const filters = [...root.querySelectorAll('nav:not(.tabs) button')];
  const tabs = [...root.querySelectorAll('.tabs button')];
  const description = root.querySelector('p')!;
  let active = 0;
  function select(publicTab: boolean) {
    tabs.forEach((b, i) => {
      b.classList.toggle('on', i === Number(publicTab));
      b.setAttribute('aria-pressed', String(i === Number(publicTab)));
    });
    filters[0].parentElement!.hidden = publicTab;
    description.textContent = publicTab ? 'Latest · Online & Champion' : 'Last 20 games on this device';
    if (publicTab) gallery(list, watch);
    else render(active);
  }
  tabs[0].addEventListener('click', () => select(false));
  tabs[1].addEventListener('click', () => select(true));
  const list = root.querySelector<HTMLElement>('.replay-list')!;
  function render(filter: number) {
    filters.forEach((b, i) => {
      b.classList.toggle('on', i === filter);
      b.setAttribute('aria-pressed', String(i === filter));
    });
    list.replaceChildren();
    active = filter;
    const items = library();
    for (const item of items) {
      const r = item.replay;
      const mode = r.info?.mode ?? (item.code ? 'quick' : undefined);
      const group = !mode ? 0 : mode === 'quick' || mode === 'friends' ? 1 : 2;
      if (filter && group !== filter) continue;
      const final = frames(r).at(-1)!;
      const winner = final.winner;
      const title =
        winner == null
          ? 'Match'
          : item.seat == null
            ? '🏆 ' + r.names[winner]
            : won(final, item.seat)
              ? '🏆 Victory'
              : 'Defeat';
      const card = el(`<article class="card">
        <header><strong>${esc(title)}</strong><span class="tag">${r.info?.champion ? 'Vs Bot Champion' : mode ? modes[mode] : 'Unknown mode'}</span></header>
        <div class="lineup">${r.names.map((name, i) => `<span>${avatar(r, i)}${esc(name)}</span>`).join('')}</div>
        ${summary(r)}<time class="muted">${new Date(r.started).toLocaleString()}</time>
        <footer><button class="btn small entry">▶ Watch</button>
        ${item.code ? '<button class="btn small blue copy">Share</button>' : ''}
        <button class="btn small ghost remove" title="Delete from device" aria-label="Delete from device">🗑️</button></footer></article>`);
      card.querySelector<HTMLButtonElement>('.entry')!.onclick = () => watch(item);
      const copy = card.querySelector<HTMLButtonElement>('.copy');
      if (copy) copy.onclick = () => void share(item);
      card.querySelector<HTMLButtonElement>('.remove')!.onclick = () => {
        const message = item.expires
          ? 'Delete this device copy? Shared copies and existing publications stay available.'
          : item.code
            ? 'Delete this device copy? Existing links will keep working until they expire.'
            : 'Delete this replay from this device?';
        if (!confirm(message)) return;
        try {
          removeRecording(item);
          render(filter);
        } catch {
          toast('Could not delete this recording.');
        }
      };
      const publish = publicationButton(item);
      if (publish) card.querySelector('.remove')!.before(publish);
      list.append(card);
    }
    if (filter !== 2)
      list.append(...managedReplays(new Set(items.map((x) => x.code ?? '')), () => render(filter)));
    if (!list.children.length)
      list.append(
        el('<div class="card center">🎬 No matches here yet. Finish a game to save a replay.</div>'),
      );
  }
  filters.forEach((b, i) => b.addEventListener('click', () => render(i)));
  select(false);
}
