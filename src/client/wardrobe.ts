import './game/dance-preview';
// Wardrobe (pick hats, wall styles, victory dances, see emotes), the XP bar on the results card and
// the gift-box celebration when something unlocks.

import './wardrobe.css';
import { selectedRewards, toggleReward } from './rewards';
import { BADGES, REWARDS, type Track, type BadgeProgress } from '../shared/achievements';
import { accessoryArt, accessories, slots, type Slot } from '../shared/accessories';
import { evolution, stages } from '../shared/evolution';
import { guest } from './guest';
import './taunt.css';
import {
  ALL_ITEMS, type CosmeticItem, type CosmeticKind, type FxSlot, effects, fxSlots, DANCES, EMOTE_ITEMS, FIRST_WIN_BONUS, HATS, MAX_UNLOCK_LEVEL, WALLS,
  mythicDance, isUnlocked, levelProgress, nextUnlock,
} from '../shared/cosmetics';
import { COLORS, COLOR_NAMES } from '../shared/protocol';
import { track } from './analytics';
import { buzz, sfx } from './audio';
import { pawnSvg, shapesSvg, wallSvg } from './game/looks';
import {
  type XpResult, type EquipChange, awardKingslayer, equip, equipWithUndo, undoEquip, equipped, freshCount, isFresh, isGm, level, markSeen, onProgress, wearOutfit, wearable, xp, journeyDays, journeyStatus,
} from './progress';
import { collections, milestones, rarity, readLocker, writeLocker } from './collection';
import { el, esc, toast } from './ui';

const badgeArt: Record<Track, string> = {
  kingslayer: '<path fill="#4d2677" d="M16 2 29 9V23L16 30 3 23V9Z"/><path fill="#ffcb44" d="M8 22 6 11 12 15 16 7 20 15 26 11 24 22Z"/><path fill="#fa365c" d="M16 14 19 17 16 20 13 17Z"/>',
  warrior: '<path fill="#ff706c" d="M16 2 28 7V15Q27 25 16 30Q5 25 4 15V7Z"/><path fill="#ffe66b" d="M16 7 18 13 24 13 19 17 21 23 16 19 11 23 13 17 8 13 14 13Z"/>',
  architect: '<path fill="#f5b15c" d="M3 6H29V27H3Z"/><path d="M3 13H29M3 20H29M16 6V13M10 13V20M22 13V20M16 20V27"/><path stroke="white" d="M6 9H12"/>',
  leap: '<path fill="#8ee6ff" d="M3 6Q17 5 24 18L28 26Q18 28 14 22Q7 22 7 16Q3 13 3 6Z"/><path fill="none" d="M7 16Q15 15 19 20M14 22L18 23"/><path fill="#ffe66b" d="M24 2 26 7 31 9 26 11 24 16 22 11 17 9 22 7Z"/>',
};

const KIND_LABEL: Record<CosmeticKind, string> = {
  hat: 'Hat', wall: 'Wall', dance: 'Victory dance', emote: 'Emote',
  skin: 'Skin', aura: 'Aura', trail: 'Trail', spawn: 'Spawn', victory: 'Victory FX',
  outfit: 'Outfit', wings: 'Wings', face: 'Face', pet: 'Companion',
};
const isFx = (kind: CosmeticKind): kind is FxSlot => fxSlots.some(k => k === kind);
const isSlot = (kind: CosmeticKind): kind is Slot | FxSlot => slots.some(k => k === kind) || isFx(kind);
function listFor(kind: CosmeticKind): CosmeticItem[] {
  if (isSlot(kind)) return [
    { kind, id: 'none', name: 'None', level: 1 },
    ...(isFx(kind)?effects:accessories).filter(i => i.kind === kind),
  ];
  return { hat: HATS, wall: WALLS, dance: DANCES, emote: EMOTE_ITEMS }[kind];
}
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const unlockLabel = (item: CosmeticItem) => item.journeyDays === undefined
  ? `Level ${item.level}` : `${item.journeyDays} completed Journey days`;

function itemArt(i: CosmeticItem, color: string, big = false): string {
  if (isSlot(i.kind)) return pawnSvg(color, 'classic', { tight: !big, wear: i.id==='none'?{}:{ [i.kind]: i.id }, preview:isFx(i.kind)?i.kind:undefined });
  if (i.kind === 'hat') return pawnSvg(color, i.id, { tight: !big, wear: equipped() });
  if (i.kind === 'wall') return wallSvg(color, i.id);
  if (i.kind === 'dance') return `<victory-preview class="dance-wrap dance-${esc(i.id)}" data-dance="${esc(i.id)}">${pawnSvg(color, equipped().hat, { tight: !big, wear: equipped() })}</victory-preview>`;
  return `<span class="emo">${esc(i.id)}</span>`;
}

// ---------------------------------------------------------------- menu chip

/** Level, XP bar and the way into the wardrobe, for the menu card. */
export function profileChip(): { node: HTMLElement; stop: () => void } {
  const node = el(`<button class="xp-chip" data-act="wardrobe" aria-label="Wardrobe">
      <span class="xc-lv"></span>
      <span class="xc-mid"><span class="xc-bar"><i></i></span><span class="xc-num"></span></span>
      <span class="xc-go">👕 Wardrobe<span class="xc-dot" hidden></span></span>
    </button>`);
  const render = () => {
    const p = levelProgress(xp());
    node.querySelector('.xc-lv')!.textContent = isGm() ? '👑 GM' : `Lv ${p.level}`;
    node.querySelector<HTMLElement>('.xc-bar i')!.style.width = isGm() ? '100%' : `${Math.round((p.into / p.need) * 100)}%`;
    const next = isGm() ? null : nextUnlock(p.level);
    node.querySelector('.xc-num')!.textContent = isGm() ? 'Game Master · all unlocked' : next
      ? `${p.into} / ${p.need} XP · next: ${next.kind === 'emote' ? next.id : next.name}`
      : `${p.into} / ${p.need} XP · XP rewards unlocked!`;
    const fresh = freshCount();
    node.querySelector<HTMLElement>('.xc-dot')!.hidden = fresh === 0;
    node.setAttribute('aria-label', `Wardrobe. Level ${p.level}${fresh ? `, ${fresh} new` : ''}`);
  };
  render();
  return { node, stop: onProgress(render) };
}

/** The player's own pawn for the menu name bar. */
export function myPawn(): string {
  return pawnSvg(COLORS[0], equipped().hat, { tight: true, cls: 'me', wear: equipped() });
}

// ----------------------------------------------------------------- wardrobe

export function openWardrobe(onClose?: () => void) {
  let locker = readLocker();
  let tab: CosmeticKind = 'hat';
  let color = 0;
  track('wardrobe_opened', { level: level(), new_items: freshCount() });
  const node = el(`
    <div class="overlay wardrobe" style="position:fixed" role="dialog" aria-modal="true" aria-labelledby="wd-title">
      <div class="card">
        <h2 id="wd-title">👕 Wardrobe</h2>
        <div class="wd-level"></div>
        <div class="wd-stage">
          <div class="wd-pawn"></div>
          <div class="wd-wall"></div>
          <div class="wd-colors" role="group" aria-label="Preview colour">
            ${COLORS.map((c, i) => `<button data-color="${i}" style="--c:${c}" aria-label="${COLOR_NAMES[i]}"></button>`).join('')}
          </div>
        </div>
        <p class="muted center wd-note" aria-live="polite"></p>
        <details class="wd-book">
          <summary>Collection book <span class="wd-total"></span></summary>
          <div class="wd-badges"></div>
          <h3>Online badges <button class="wd-refresh" type="button">Refresh</button></h3>
          <div class="wd-online" aria-live="polite"></div>
          <small>Rewards apply when you join an online room. An online companion replaces your outfit pet there. Finished online games only. Badges stay with this browser and guest. Clearing cookies loses access.</small>
          <h3>My outfits</h3><small>Save stores the items you have equipped, excluding previews.</small>
          <div class="wd-slots"></div>
          <h3>Board effects · This device</h3>
          <div class="wd-options">
            <label><input type="checkbox" data-effect="trails"> Star trails</label>
            <label><input type="checkbox" data-effect="aura"> Glow aura</label>
          </div>
          <small>Applies to all pawns on your next board. Reduced motion hides trails.</small>
        </details>
        <div class="wd-filters">
          <select aria-label="Collection" class="wd-set"><option value="">All sets</option>
            ${collections.map(c => `<option>${c.name}</option>`).join('')}
          </select>
          <select aria-label="Unlock status" class="wd-status"><option>All items</option><option>Unlocked</option><option>Locked</option></select>
          <select aria-label="Rarity" class="wd-rarity"><option value="">All tiers</option><option>Common</option><option>Rare</option><option>Epic</option><option>Legendary</option><option>Mythic</option></select>
        </div>
        <div class="seg wd-tabs" role="tablist">
          <button data-tab="hat" class="on">Hats<i hidden></i></button>
          <button data-tab="outfit">Outfits<i hidden></i></button>
          <button data-tab="wings">Wings<i hidden></i></button>
          <button data-tab="face">Faces<i hidden></i></button>
          <button data-tab="pet">Pets<i hidden></i></button>
          <button data-tab="wall">Walls<i hidden></i></button>
          <button data-tab="dance">Dances<i hidden></i></button>
          <button data-tab="emote">Emotes<i hidden></i></button>
          ${fxSlots.map(key => '<button data-tab="'+key+'">'+KIND_LABEL[key]+'<i hidden></i></button>').join('')}
        </div>
        <p class="wd-instruction"></p>
        <div class="wd-grid"></div>
        <details class="wd-how">
          <summary>How do I earn XP?</summary>
          <ul>
            <li><b>Online game</b> +25 XP, <b>win</b> +35 (4 players: +50)</li>
            <li><b>Vs Bot</b> +10 / 15 / 20 XP by level, <b>win</b> +5 / 15 / 30</li>
            <li><b>Pass &amp; Play</b> +10 XP</li>
            <li><b>First win of the day</b> +${FIRST_WIN_BONUS} XP bonus</li>
            <li><b>Daily Journey</b> bonus XP and Starlight Traveler rewards for completed Journey days.</li>
          </ul>
          <p class="muted">Games need at least 4 rounds. Progress is saved on this device.</p>
        </details>
        <button class="btn green" data-act="close">Done</button>
      </div>
      <div class="wd-feedback" hidden><span role="status"></span><button type="button" data-act="undo-equip">Undo</button></div>
    </div>`);

  const renderLevel = () => {
    const p = levelProgress(xp());
    const gm = isGm();
    const next = gm ? null : nextUnlock(p.level);
    node.querySelector('.wd-level')!.innerHTML = `
      <div class="wd-lvrow"><span class="lvbadge">${gm ? '👑 GM' : `Lv ${p.level}`}</span>
        <span class="xpbar"><i style="width:${gm ? 100 : Math.round((p.into / p.need) * 100)}%"></i></span>
        <span class="muted">${gm ? '∞' : `${p.into}/${p.need}`}</span></div>
      <div class="muted center wd-next">${next
        ? `Next unlock at <b>Lv ${next.level}</b>: ${next.kind === 'emote' ? next.id : esc(next.name)}`
        : gm ? 'Game Master: everything is unlocked for you. 👑'
        : p.level >= MAX_UNLOCK_LEVEL ? 'All XP rewards unlocked. Daily Journey has its own collection!' : ''}</div>`;
  };

  const set = node.querySelector<HTMLSelectElement>('.wd-set')!;
  const unlockFilter = node.querySelector<HTMLSelectElement>('.wd-status')!;
  const tier = node.querySelector<HTMLSelectElement>('.wd-rarity')!;
  const online = node.querySelector<HTMLElement>('.wd-online')!;
  const refresh = node.querySelector<HTMLButtonElement>('.wd-refresh')!;
  const loadBadges = async () => {
    if (refresh.disabled) return;
    refresh.disabled = true;
    online.textContent = 'Loading badges…';
    try {
      const response = await fetch('/api/achievements?pid=' + encodeURIComponent(guest().id), {
        cache: 'no-store', signal: AbortSignal.timeout?.(6000),
      });
      if (!response.ok) throw Error('offline');
      const data = await response.json() as BadgeProgress;
      if (data.earned.includes('kingslayer')) {
        const bonus = await awardKingslayer();
        if (bonus) toast('🏅 Kingslayer · +' + bonus + ' XP');
      }
      const renderRewards = () => {
        const selected = selectedRewards();
        online.innerHTML = BADGES.map(b => {
          const earned = data.earned.includes(b.id);
          const total = b.metric === 'gmWin' ? Number(earned) : data[b.metric];
          const value = Math.min(b.target, total);
          return `<div class="wd-medal ${earned ? 'earned' : ''}">
            <span aria-hidden="true"><svg viewBox="0 0 32 32" stroke="#291946" stroke-width="2"
              stroke-linejoin="round" stroke-linecap="round">${badgeArt[b.id]}</svg></span>
            <div><b>${b.name}</b><small>${b.label}</small>
              <progress aria-label="${b.name}" max="${b.target}" value="${value}"></progress></div>
            <strong>${earned ? '✓ Earned' : value + ' / ' + b.target}</strong>
            ${REWARDS.filter(r => r.metric === b.metric).map(r => {
              const active = selected.includes(r);
              return `<div class="wd-reward">
                ${r.kind === 'pet' ? `<svg aria-hidden="true" viewBox="15 -11 35 36">${shapesSvg(accessoryArt(r.id), COLORS[0])}</svg>` : '<span aria-hidden="true">✦</span>'}
                <div><small>${r.metric === 'gmWin' ? (r.kind === 'pet' ? 'Companion' : 'Title') : (r.kind === 'pet' ? 'III · Companion' : 'II · Title')}</small><b>${r.name}</b></div>
                ${data.earned.includes(r.id)
                  ? `<button type="button" data-reward="${r.id}" aria-label="Wear ${r.name}" aria-pressed="${active}">${active ? 'Remove' : 'Wear'}</button>`
                  : `<strong>${Math.min(r.target, total)} / ${r.target}</strong>`}
              </div>`;
            }).join('')}
          </div>`;
        }).join('');
        online.querySelectorAll<HTMLButtonElement>('[data-reward]').forEach(button => {
          button.onclick = () => {
            const reward = REWARDS.find(r => r.id === button.dataset.reward)!;
            toggleReward(reward);
            renderRewards();
            online.querySelector<HTMLButtonElement>(`[data-reward="${reward.id}"]`)?.focus({ preventScroll: true });
          };
        });
      };
      renderRewards();
    } catch {
      online.textContent = 'Badges unavailable. Refresh when you’re back online.';
    } finally { refresh.disabled = false; }
  };
  refresh.addEventListener('click', loadBadges);
  const book = node.querySelector<HTMLDetailsElement>('.wd-book')!;
  book.addEventListener('toggle', () => { if (book.open) void loadBadges(); });

  const renderBook = () => {
    const lv = level();
    node.querySelector('.wd-total')!.textContent = `${ALL_ITEMS.filter(i => isUnlocked(i, lv, journeyDays())).length} / ${ALL_ITEMS.length}`;
    node.querySelector('.wd-badges')!.innerHTML = milestones(lv, journeyStatus().journeyDays).map(m =>
      `<div class="${m.count === m.total ? 'complete' : ''}"><b>${m.count === m.total ? '🏅 ' : ''}${m.name}</b>
        <span>${m.count}/${m.total}</span><progress max="${m.total}" value="${m.count}"></progress></div>`).join('');
    node.querySelector('.wd-slots')!.innerHTML = locker.slots.map((slot, n) => {
      const outfit = slot && wearable(slot);
      const names = outfit && ALL_ITEMS.filter(i => i.kind !== 'emote' && i.id === outfit[i.kind])
        .map(i => i.name).join(' · ');
      return `<div><span class="wd-mini">${outfit ? pawnSvg(COLORS[color], outfit.hat, { wear: outfit }) : n + 1}</span>
        <span>${names || 'Empty slot'}</span>
        <button data-save="${n}" aria-label="Save equipped outfit to slot ${n + 1}">${slot ? 'Replace' : 'Save'}</button>
        <button data-wear="${n}" ${slot ? '' : 'disabled'} aria-label="Wear outfit ${n + 1}">Wear</button></div>`;
    }).join('');
    node.querySelectorAll<HTMLInputElement>('[data-effect]').forEach(input => {
      input.checked = locker[input.dataset.effect as 'trails' | 'aura'];
    });
  };

  let preview: CosmeticItem | undefined;
  let form = 0;
  const note = node.querySelector<HTMLElement>('.wd-note')!;
  const defaultNote = 'Tap an unlocked item to equip instantly. Locked items are preview only.';
  const renderStage = () => {
    const c = COLORS[color];
    const cos = equipped();
    const item = preview;
    const hat = item?.kind === 'hat' ? item.id : cos.hat;
    const dance = item?.kind === 'dance' ? item.id : '';
    const pawn = node.querySelector<HTMLElement>('.wd-pawn')!;
    const wear = { ...cos };
    if (item && isSlot(item.kind)) {
      if (item.id === 'none') delete wear[item.kind];
      else wear[item.kind] = item.id;
    }
    const avatar = pawnSvg(c, hat, {
      wear,
      preview: item && isFx(item.kind) ? item.kind : undefined,
      form: dance ? 3 : form,
      reacting: item?.kind === 'hat' && form === 1,
      cls: item && (isSlot(item.kind) || item.kind === 'hat') ? 'wd-try' : '',
    });
    pawn.innerHTML = dance
      ? `<victory-preview class="dance-wrap play dance-${esc(dance)}" data-dance="${esc(dance)}">${avatar}</victory-preview>`
      : item?.kind === 'emote' ? `${avatar}<span class="wd-bubble">${esc(item.id)}</span>` : avatar;
    node.querySelector('.wd-wall')!.innerHTML = item?.kind === 'wall' ? wallSvg(c, item.id, 'wd-try') : wallSvg(c, cos.wall);
    node.querySelectorAll<HTMLElement>('[data-color]').forEach((b) => b.classList.toggle('on', Number(b.dataset.color) === color));
    if (!item) { note.innerHTML = defaultNote; return; }
    const growth = item.kind === 'hat' ? evolution(item.id) : undefined;
    const open = isUnlocked(item, level(), journeyDays());
    const equippedNow = item.kind !== 'emote' && (cos[item.kind] ?? 'none') === item.id;
    const status = !open ? '🔒 Preview only · ' + unlockLabel(item) : equippedNow ? '✓ Equipped' : 'Preview';
    note.innerHTML = `<strong>${esc(item.kind === 'emote' ? item.id : item.name)}</strong> · ${item.id === 'none' ? '' : rarity(item) + ' · '}${status}
      ${isFx(item.kind) && equippedNow ? '<br>Synced on your next match.' : ''}
      ${(item.kind === 'trail' || item.kind === 'aura') && item.id !== 'none' ? '<br>Equipping enables this effect for all pawns on this device.' : ''}
      ${mythicDance(dance) ? '<br>Enable Glow aura and Star trails in Collection book for matching effects.' : ''}
      ${item.id === 'cloud' ? '<br>Storms when a wall lengthens your route.' : ''}
      ${item.id === 'sleepy' ? '<br>Wakes when you jump over a pawn.' : ''}
      ${growth ? `<span class="wd-forms" role="group" aria-label="Preview evolution">
        ${growth.names.map((name, i) => `<button data-form="${i}" aria-pressed="${i === form}">
          ${pawnSvg(c, item.id, { form: i })}<b>${name}</b><small>${stages[i]}</small>
        </button>`).join('')}
      </span>` : ''}
      <span class="wd-actions">
        ${growth ? '<button data-act="form">Next form</button>' : ''}
        ${item.id === 'cloud' || item.id === 'sleepy' ? '<button data-act="react">React</button>' : ''}
        <button data-act="repeat">Replay</button>
        <button data-act="restore">Back to outfit</button>
      </span>`;
  };

  const renderTabs = () => {
    node.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => {
      const k = b.dataset.tab as CosmeticKind;
      b.classList.toggle('on', k === tab);
      b.setAttribute('aria-selected', String(k === tab));
      const list = listFor(k);
      b.querySelector('i')!.hidden = k === tab || !list.some(isFresh);
    });
  };

  const tileState = (i: CosmeticItem, cos: ReturnType<typeof equipped>, lv: number, days: number) => {
    const open = isUnlocked(i, lv, days);
    const on = i.kind !== 'emote' && (cos[i.kind] ?? 'none') === i.id;
    const trying = preview?.kind === i.kind && preview.id === i.id && !on;
    const name = i.kind === 'emote' ? `Emote ${i.id}` : i.name;
    const action = open && !on && i.kind !== 'emote' ? 'Equip' : 'Preview';
    const aria = `${action} ${name}${on ? ', equipped' : open ? '' : `, locked, ${unlockLabel(i)}`}`;
    return { open, on, trying, aria };
  };
  const equippedLabel = (i: CosmeticItem) => `✓ ${i.id === 'none' ? 'Active' : 'Equipped'}`;
  const refreshGridSelection = () => {
    const cos = equipped(), lv = level(), days = journeyDays();
    const items = new Map(listFor(tab).map(i => [i.id, i]));
    node.querySelectorAll<HTMLButtonElement>('.wd-tile').forEach(tile => {
      const i = items.get(tile.dataset.id!);
      if (!i) return;
      const { on, trying, aria } = tileState(i, cos, lv, days);
      tile.classList.toggle('on', on);
      tile.classList.toggle('previewing', trying);
      tile.setAttribute('aria-pressed', String(on));
      tile.setAttribute('aria-label', aria);
      const badge = tile.querySelector('.wd-equipped');
      if (on && !badge) {
        const label = el('<span class="wd-equipped"></span>');
        label.textContent = equippedLabel(i);
        tile.appendChild(label);
      } else if (!on) badge?.remove();
    });
  };

  const renderGrid = () => {
    const lv = level();
    const days = journeyDays();
    const cos = equipped();
    const group = collections.find(c => c.name === set.value);
    const list = listFor(tab).filter(i =>
      (i.id !== 'none' || (!tier.value && !unlockFilter.selectedIndex)) &&
      (!group || group.ids.includes(i.id)) && (!tier.value || rarity(i) === tier.value) &&
      (unlockFilter.selectedIndex === 0 || isUnlocked(i, lv, days) === (unlockFilter.selectedIndex === 1)));
    const c = COLORS[color];
    node.querySelector('.wd-instruction')!.textContent = tab === 'emote' ? 'Tap an emote to preview it.' : 'Tap to equip · Locked items preview only';
    node.querySelector('.wd-grid')!.className = `wd-grid ${tab}`;
    node.querySelector('.wd-grid')!.innerHTML = list.map((i) => {
      const { open, on, trying, aria } = tileState(i, cos, lv, days);
      const label = i.kind === 'emote' ? (open ? 'Unlocked' : '') : esc(i.name);
      return `<button class="wd-tile ${open ? '' : 'locked'} ${on ? 'on' : ''} ${trying ? 'previewing' : ''} ${isFresh(i) ? 'fresh' : ''}"
          data-id="${esc(i.id)}" aria-pressed="${on}" aria-label="${esc(aria)}">
        <span class="wd-art">${itemArt(i, c)}</span>
        <span class="wd-name">${open ? label : i.journeyDays === undefined ? `🔒 Lv ${i.level}` : `🔒 ${i.journeyDays} Journey days`}</span>
        ${on ? `<span class="wd-equipped">${equippedLabel(i)}</span>` : ''}
        ${isFresh(i) ? '<span class="wd-new">NEW</span>' : ''}
      </button>`;
    }).join('') || '<div class="wd-empty">No matches in this tab. <button data-reset>Clear filters</button></div>';
  };

  const renderAll = () => { renderBook(); renderLevel(); renderStage(); renderTabs(); renderGrid(); };
  renderAll();

  let saving = false;
  let closePending = false;
  let lastUndo: { change: EquipChange; effect?: 'trails' | 'aura' } | undefined;
  let feedbackTimer = 0;
  const feedback = node.querySelector<HTMLElement>('.wd-feedback')!;
  const undoButton = feedback.querySelector<HTMLButtonElement>('[data-act=undo-equip]')!;
  const clearFeedback = () => {
    window.clearTimeout(feedbackTimer);
    feedback.hidden = true;
    lastUndo = undefined;
  };
  const showFeedback = (message: string, undo?: typeof lastUndo) => {
    window.clearTimeout(feedbackTimer);
    lastUndo = undo;
    feedback.querySelector('[role=status]')!.textContent = message;
    undoButton.hidden = !undo;
    feedback.hidden = false;
    feedbackTimer = window.setTimeout(clearFeedback, 9000);
  };
  // Let keyboard users keep the Undo button while it is focused.
  undoButton.addEventListener('focus', () => window.clearTimeout(feedbackTimer));
  undoButton.addEventListener('blur', () => {
    window.clearTimeout(feedbackTimer);
    if (!feedback.hidden) feedbackTimer = window.setTimeout(clearFeedback, 9000);
  });
  const focusTile = (id: string) => node.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  const close = () => {
    if (saving) { closePending = true; return; }
    clearFeedback();
    void markSeen(tab).catch(() => { /* storage unavailable */ });
    node.remove();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };

  const persist = () => {
    if (!writeLocker(locker)) toast('Storage unavailable. Changes may not persist.');
  };
  node.addEventListener('change', e => {
    const input = e.target as HTMLInputElement;
    const key = input.dataset.effect;
    if (key === 'trails' || key === 'aura') {
      if (lastUndo?.effect === key) lastUndo.effect = undefined;
      locker = readLocker();
      locker[key] = input.checked;
      persist();
    } else if (input.matches('select')) {
      preview = undefined;
      form = 0;
      renderStage();
      renderGrid();
    }
  });

  node.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    if (t === node || t.closest('[data-act=close]')) return close();
    if (saving) return;
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (t.hasAttribute('data-reset')) {
      set.selectedIndex = tier.selectedIndex = unlockFilter.selectedIndex = 0;
      renderGrid();
      return;
    }
    if (t.dataset.save !== undefined) {
      const n = Number(t.dataset.save);
      locker.slots[n] = equipped();
      persist();
      renderBook();
      return;
    }
    if (t.dataset.wear !== undefined) {
      const slot = locker.slots[Number(t.dataset.wear)];
      if (slot) {
        saving = true;
        clearFeedback();
        try {
          await wearOutfit(slot);
          preview = undefined;
          form = 0;
          renderAll();
          sfx.select();
        } catch { toast('Unable to wear this outfit. Try again.'); }
        finally {
          saving = false;
          if (closePending) close();
        }
      }
      return;
    }
    const choice = t.closest<HTMLButtonElement>('[data-form]');
    if (preview && choice) {
      form = Number(choice.dataset.form);
      renderStage();
      note.querySelector<HTMLButtonElement>(`[data-form="${form}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (act === 'undo-equip' && lastUndo) {
      const undo = lastUndo;
      saving = true;
      clearFeedback();
      try {
        if (!await undoEquip(undo.change)) {
          preview = undefined;
          form = 0;
          renderAll();
          toast('Your outfit changed. Choose the item again to restore it.');
          return;
        }
        if (undo.effect) {
          locker = readLocker();
          locker[undo.effect] = false;
          persist();
        }
        preview = undefined;
        form = 0;
        renderStage();
        renderBook();
        if (tab === undo.change.kind) refreshGridSelection();
        else renderGrid();
        track('cosmetic_equipped', { kind: undo.change.kind, item: undo.change.before, level: level(), from: 'undo' });
        showFeedback('✓ Previous item restored');
        if (tab === undo.change.kind) focusTile(undo.change.before);
      } catch { toast('Unable to undo. Try choosing the item again.'); }
      finally {
        saving = false;
        if (closePending) close();
      }
      return;
    }
    if (preview && act) {
      if (act === 'restore') {
        preview = undefined;
        form = 0;
        refreshGridSelection();
      } else if (act === 'form') form = (form + 1) % stages.length;
      else if (act === 'react') form = 1 - form;
      else if (act === 'repeat' && preview.kind === 'emote') sfx.emote();
      renderStage();
      return;
    }
    const tb = t.closest<HTMLElement>('[data-tab]');
    if (tb) {
      sfx.click();
      // Leaving a tab clears its NEW badges: they were seen.
      void markSeen(tab).then(() => { if (node.isConnected) renderTabs(); }).catch(() => { /* storage unavailable */ });
      preview = undefined;
      form = 0;
      renderStage();
      tab = tb.dataset.tab as CosmeticKind;
      renderTabs();
      renderGrid();
      return;
    }
    const cb = t.closest<HTMLElement>('[data-color]');
    if (cb) {
      sfx.select();
      color = Number(cb.dataset.color);
      renderBook();
      renderStage();
      renderGrid();
      return;
    }
    const tile = t.closest<HTMLElement>('.wd-tile');
    if (!tile) return;
    const item = listFor(tab).find(i => i.id === tile.dataset.id);
    if (!item) return;
    preview = item;
    form = 0;
    if (item.kind === 'emote' || !isUnlocked(item, level(), journeyDays())) {
      if (item.kind === 'emote') sfx.emote();
      else sfx.click();
      renderStage();
      refreshGridSelection();
      focusTile(item.id);
      node.querySelector('.wd-stage')!.scrollIntoView({ block: 'start' });
      return;
    }
    saving = true;
    try {
      const result = await equipWithUndo(item);
      if (result.status === 'locked') {
        renderStage();
        renderGrid();
        toast('This item is still locked.');
        return;
      }
      if (result.status === 'equipped') {
        let effect: 'trails' | 'aura' | undefined;
        if (item.id !== 'none' && (item.kind === 'trail' || item.kind === 'aura')) {
          locker = readLocker();
          const flag = item.kind === 'trail' ? 'trails' : 'aura';
          if (!locker[flag]) {
            locker[flag] = true;
            effect = flag;
            persist();
            renderBook();
          }
        }
        sfx.select();
        buzz(15);
        track('cosmetic_equipped', { kind: item.kind, item: item.id, level: level(), from: 'one_tap' });
        showFeedback(item.id === 'none' ? `✓ ${KIND_LABEL[item.kind]} removed` : `✓ ${item.name} equipped`,
          { change: result.change, effect });
      } else {
        // An already-equipped item can still be inspected/replayed without a write.
        sfx.click();
        node.querySelector('.wd-stage')!.scrollIntoView({ block: 'start' });
      }
      renderStage();
      refreshGridSelection();
      focusTile(item.id);
    } catch {
      preview = undefined;
      renderStage();
      refreshGridSelection();
      toast('Unable to save this item. Try again.');
    } finally {
      saving = false;
      if (closePending) close();
    }

  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(node);
}

// ------------------------------------------------------------ results XP

/** Fill the XP bar on the results card, then celebrate any unlocks. */
export function playXp(slot: HTMLElement, res: XpResult) {
  slot.innerHTML = `
    <div class="xp-box">
      <div class="xp-lines">${res.lines.map((l, i) =>
        `<span class="xp-pill" style="animation-delay:${0.15 + i * 0.18}s">+${l.xp} ${esc(l.label)}</span>`).join('')}</div>
      <div class="xp-row"><span class="lvbadge">Lv ${res.levelBefore}</span>
        <span class="xpbar"><i></i></span><b class="xp-gain">+0 XP</b></div>
    </div>`;
  const badge = slot.querySelector<HTMLElement>('.lvbadge')!;
  const bar = slot.querySelector<HTMLElement>('.xpbar i')!;
  const gain = slot.querySelector<HTMLElement>('.xp-gain')!;
  const start = levelProgress(res.before);
  bar.style.width = `${(start.into / start.need) * 100}%`;

  const finish = () => {
    const end = levelProgress(res.after);
    badge.textContent = `Lv ${end.level}`;
    bar.style.width = `${(end.into / end.need) * 100}%`;
    gain.textContent = `+${res.gained} XP`;
    if (res.levelAfter > res.levelBefore) levelUpFx(slot, res.levelAfter);
    if (res.unlocked.length) window.setTimeout(() => showUnlocks(res.unlocked), reduced() ? 300 : 900);
  };
  if (reduced()) { finish(); return; }

  // Count up in small steps; the bar wraps around at each level up.
  const steps = Math.min(30, res.gained);
  let i = 0;
  const timer = window.setInterval(() => {
    if (!slot.isConnected) { clearInterval(timer); return; }
    i++;
    const v = res.before + Math.round((res.gained * i) / steps);
    const p = levelProgress(v);
    if (`Lv ${p.level}` !== badge.textContent) {
      badge.textContent = `Lv ${p.level}`;
      bar.style.transition = 'none';
      bar.style.width = '0%';
      void bar.offsetWidth;
      bar.style.transition = '';
      levelUpFx(slot, p.level);
    }
    bar.style.width = `${(p.into / p.need) * 100}%`;
    gain.textContent = `+${v - res.before} XP`;
    if (i % 2 === 0) sfx.xpTick(i);
    if (i >= steps) { clearInterval(timer); finish(); }
  }, 900 / steps + 20);
}

function levelUpFx(slot: HTMLElement, lv: number) {
  sfx.levelUp();
  buzz([40, 30, 80]);
  const box = slot.querySelector('.xp-box')!;
  box.querySelector('.lvup')?.remove();
  box.prepend(el(`<div class="lvup">LEVEL ${lv}!</div>`));
}

// --------------------------------------------------------- unlock reveal

export function confetti(host: HTMLElement, n = 36) {
  if (reduced()) return;
  const colors = [...COLORS, '#8f63ff', '#ff6fcf'];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.className = 'cf';
    const a = Math.random() * Math.PI * 2;
    const d = 120 + Math.random() * 180;
    p.style.setProperty('--dx', `${Math.cos(a) * d}px`);
    p.style.setProperty('--dy', `${Math.sin(a) * d - 60}px`);
    p.style.setProperty('--r', `${Math.random() * 720 - 360}deg`);
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = `${Math.random() * 0.08}s`;
    host.appendChild(p);
    window.setTimeout(() => p.remove(), 1400);
  }
}

/** One gift box per unlocked item: shake, pop, reveal, offer to wear it. */
export function showUnlocks(items: CosmeticItem[], onDone?: () => void) {
  let idx = 0;
  let revealing = false;
  const node = el(`<div class="overlay unlock" style="position:fixed" role="dialog" aria-modal="true" aria-live="polite"></div>`);
  const step = () => {
    const item = items[idx];
    const wearable = item.kind !== 'emote';
    node.innerHTML = `
      <div class="ul-wrap">
        <div class="ul-rays" aria-hidden="true"></div>
        <div class="ul-box" aria-hidden="true">🎁</div>
        <div class="ul-item ${item.kind}">${itemArt(item, COLORS[0], true)}</div>
        <div class="card ul-card">
          <p class="ul-kicker">NEW ${KIND_LABEL[item.kind].toUpperCase()} UNLOCKED!</p>
          <h2 class="ul-name">${item.kind === 'emote' ? `${esc(item.id)} emote` : esc(item.name)}</h2>
          <p class="muted">${item.kind === 'emote' ? 'It is in your emote tray now.'
            : isSlot(item.kind) ? 'Mix it with any hat, outfit, wings, face or companion.'
            : item.kind === 'hat' ? 'Your pawn wears it on the board, online for everyone to see.'
            : item.kind === 'dance' ? 'Your pawn busts this move when you win, for everyone to see.'
            : 'Every wall you place gets this style, in your colour.'}</p>
          ${items.length > 1 ? `<p class="muted ul-count">${idx + 1} of ${items.length}</p>` : ''}
          <div class="row">
            ${wearable ? '<button class="btn green" data-act="wear">✨ Wear it</button>' : ''}
            <button class="btn ${wearable ? 'ghost' : 'green'}" data-act="next">${idx + 1 < items.length ? 'Next 🎁' : 'Nice!'}</button>
          </div>
        </div>
      </div>`;
    node.classList.remove('open');
    void node.offsetWidth;
    sfx.click();
    window.setTimeout(() => {
      if (!node.isConnected) return;
      node.classList.add('open');
      sfx.unlock();
      buzz([30, 30, 60]);
      confetti(node.querySelector('.ul-wrap')!);
    }, reduced() ? 0 : 750);
  };
  node.addEventListener('click', async (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (!a || revealing) return;
    const item = items[idx];
    if (a === 'wear') {
      revealing = true;
      try {
        if (!await equip(item)) { toast('This item is still locked.'); return; }
        track('cosmetic_equipped', { kind: item.kind, item: item.id, level: level(), from: 'unlock' });
        toast(`Wearing ${item.name} ✨`);
      } catch { toast('Unable to save this item. Try again.'); return; }
      finally { revealing = false; }
    }
    if (idx + 1 < items.length) { idx++; step(); return; }
    node.remove();
    onDone?.();
  });
  document.body.appendChild(node);
  step();
}
