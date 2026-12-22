import './journey.css';
import { JOURNEY_COSMETICS, FIRST_WIN_BONUS, type CosmeticItem } from '../shared/cosmetics';
import { localDayKey, type JourneyReward, type JourneyView } from '../shared/daily-journey';
import { track } from './analytics';
import { pawnSvg } from './game/looks';
import { journeyStatus, onProgress, refreshJourney, revealJourney } from './progress';
import { el, esc, toast } from './ui';

type Status = JourneyView & { firstWinToday: boolean; storageAvailable?: boolean };

const MILESTONES = [7, 14, 30] as const;
const nextMilestone = (days: number) => MILESTONES.find(target => days < target);
const rewardItem = (days: number) => JOURNEY_COSMETICS.find(item => item.journeyDays === days);

function rewardArt(item: CosmeticItem) {
  const hat = item.kind === 'hat' ? item.id : 'classic';
  const wear = item.kind === 'pet' ? { pet: item.id } : item.kind === 'wings' ? { wings: item.id } : {};
  const art = pawnSvg('#3ec1ff', hat, { wear, tight: item.kind !== 'hat' });
  // The crown needs extra headroom without the large blank space in the full-body box.
  return item.kind === 'hat' ? art.replace('viewBox="-46 -92 92 124"', 'viewBox="-46 -72 92 104"') : art;
}

/** Reset follows the player's local calendar, including shorter/longer DST days. */
function resetLabel(status: Status) {
  if (status.clockBlocked) return 'Check device date';
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const minutes = Math.ceil(Math.max(0, midnight.getTime() - now.getTime()) / 60_000);
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hrs ? `Resets in ${hrs}h ${String(mins).padStart(2, '0')}m` : `Resets in ${mins}m`;
}

function meter(value: number, target: number, label: string) {
  const n = Math.max(0, Math.min(target, value));
  return `<span class="journey-meter" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${n}"><i style="width:${Math.round(n / target * 100)}%"></i></span>`;
}

function cardMarkup(s: Status) {
  const pending = s.pendingRewards.length;
  const subtitle = s.clockBlocked ? 'Check device date' :
    pending ? `${pending} reward${pending === 1 ? '' : 's'} to reveal` :
    s.fullRewardEarned ? 'All quests complete!' :
    s.dailyRewardEarned ? 'Daily chest earned!' : 'Complete 2 quests · +40 XP';
  return `<span class="journey-chip-icon" aria-hidden="true">🗺️</span>
    <span class="journey-chip-body">
      <span class="journey-chip-title">Daily Journey <span class="journey-chip-streak">🔥 ${s.streak}</span></span>
      <span class="journey-chip-dots" aria-hidden="true">${[0, 1, 2].map(i => `<i class="${i < s.completedQuests ? 'complete' : ''}"></i>`).join('')}<span>${s.completedQuests}/3 quests</span></span>
      <span class="journey-chip-sub ${pending ? 'earned' : ''}">${esc(subtitle)}</span>
    </span>
    <span class="journey-chip-arrow" aria-hidden="true">${pending ? '🎁' : '›'}</span>`;
}

function collectionMarkup(s: Status) {
  const next = nextMilestone(s.journeyDays);
  return `<section class="journey-collection" aria-labelledby="journey-collection-title">
    <div class="journey-section-head">
      <h3 id="journey-collection-title">✨ Starlight Collection</h3>
      <span class="journey-tag">${s.journeyDays} journey day${s.journeyDays === 1 ? '' : 's'}</span>
    </div>
    <p class="journey-section-note">Earn one journey day whenever you complete any two daily quests. Collected days never reset.</p>
    ${next === undefined
      ? '<div class="journey-collection-progress">All three collectibles unlocked! 🏆</div>'
      : `<div class="journey-collection-progress"><span>${s.journeyDays}/${next} days to next collectible</span>${meter(s.journeyDays, next, 'Next Starlight collectible')}</div>`}
    <ul class="journey-milestones">
      ${MILESTONES.map(days => {
        const item = rewardItem(days);
        const unlocked = s.journeyDays >= days;
        return `<li class="journey-milestone ${unlocked ? 'unlocked' : ''}">
          <span class="journey-day-marker">${unlocked ? '✓ ' : ''}Day ${days}</span>
          <span class="journey-art">${item ? rewardArt(item) : '<span aria-hidden="true">✨</span>'}</span>
          <strong>${esc(item?.name ?? 'Starlight collectible')}</strong>
          <span class="journey-milestone-caption">${unlocked ? 'Unlocked' : `${Math.max(0, days - s.journeyDays)} days to go`}</span>
        </li>`;
      }).join('')}
    </ul>
    <p class="journey-section-note">Find unlocked items in your Wardrobe.</p>
  </section>`;
}

function detailMarkup(s: Status) {
  const completed = s.completedQuests;
  return `<section class="journey-hero" aria-label="Daily Journey streak">
    <span class="journey-hero-eyebrow">COME BACK. PLAY. GLOW UP.</span>
    <div class="journey-hero-main"><span class="journey-flame" aria-hidden="true">🔥</span><div><strong>${s.streak}</strong> day streak<span>Best: ${s.bestStreak} days</span></div></div>
    <div class="journey-hero-meta"><span>📅 ${s.activeDays} active day${s.activeDays === 1 ? '' : 's'}</span><span class="journey-reset">${esc(resetLabel(s))}</span></div>
    <div class="journey-streak-rewards">
      <span class="${s.bestStreak >= 3 ? 'complete' : ''}">${s.bestStreak >= 3 ? '✓' : '✦'} 3 days · +25 XP</span>
      <span class="${s.bestStreak >= 7 ? 'complete' : ''}">${s.bestStreak >= 7 ? '✓' : '✦'} 7 days · +75 XP</span>
    </div>
    <p class="journey-hero-note">One-time streak bonuses. Missing a day resets the streak, not your collection.</p>
  </section>
  ${s.clockBlocked ? '<p class="journey-date-warning" role="status">Your device date moved backwards. New daily rewards resume when the date catches up. Already earned rewards are safe.</p>' : ''}
  <section class="journey-daily" aria-labelledby="journey-quests-title">
    <div class="journey-section-head"><h3 id="journey-quests-title">🎯 Today’s quests</h3><span class="journey-tag">${completed}/3</span></div>
    <div class="journey-daily-chest ${s.dailyRewardEarned ? 'earned' : ''}">
      <span class="journey-chest-icon" aria-hidden="true">🎁</span>
      <div>
        <strong>${s.dailyRewardEarned ? 'Daily chest earned!' : 'Complete any 2 quests'}</strong>
        <span class="journey-daily-xp">+40 XP <small>${s.dailyRewardEarned ? 'earned' : 'reward'}</small></span>
        ${meter(completed, 2, 'Daily chest quests')}
      </div>
    </div>
    <ul class="journey-quests">
      ${s.quests.map(q => `<li class="journey-quest ${q.completed ? 'complete' : ''}">
        <span class="journey-quest-mark" aria-hidden="true">${q.completed ? '✓' : '✦'}</span>
        <div><strong>${esc(q.label)}</strong>${q.discovery ? '<small>Or try this · ' + esc(q.discovery.hint) + '</small>' : ''}${meter(q.progress, q.target, q.label)}</div>
        <span class="journey-count">${Math.min(q.progress, q.target)}/${q.target}</span>
      </li>`).join('')}
    </ul>
    <div class="journey-full-bonus ${s.fullRewardEarned ? 'complete' : ''}"><span>${s.fullRewardEarned ? '✓ All quests completed' : '✨ Finish all 3 quests'}</span><strong>+10 XP${s.fullRewardEarned ? ' earned' : ''}</strong></div>
    <p class="journey-section-note">Match goals require 4+ rounds and a finish without surrender. Find replay options in Replays. Share and Publish are available for eligible online and Champion games.</p>
  </section>
  <section class="journey-extra" aria-labelledby="journey-extra-title">
    <h3 id="journey-extra-title">Daily bonuses</h3>
    <div><span>${s.clockBlocked ? '📅 Check-in on hold' : s.checkedInToday ? '✅ Daily check-in' : '📅 Daily check-in'}</span><strong>+5 XP${s.checkedInToday ? ' earned' : ''}</strong></div>
    <div><span>${s.firstWinToday ? '✅ First win today' : '🏆 First win today'}</span><strong>+${FIRST_WIN_BONUS} XP${s.firstWinToday ? ' earned' : ''}</strong></div>
    <p class="journey-section-note">First-win XP is the existing bonus, separate from your quest rewards.</p>
  </section>
  ${collectionMarkup(s)}
  <p class="journey-local-note">Rewards are added automatically. ${s.storageAvailable === false ? 'Storage is unavailable. Progress is kept only for this session.' : 'Progress belongs to this browser and works offline. Clearing site data removes local progress.'}</p>`;
}

function revealMarkup(rewards: JourneyReward[]) {
  const xp = rewards.reduce((total, r) => total + r.xp, 0);
  return `<h3 id="journey-revealed-title">🎉 Your rewards</h3>
    ${xp > 0 ? `<strong class="journey-reveal-total">+${xp} XP</strong>` : ''}
    <ul>${rewards.map(r => {
      const item = r.collectible ? rewardItem(r.collectible) : undefined;
      return `<li>${item ? `<span class="journey-art">${rewardArt(item)}</span>` : '<span aria-hidden="true">✨</span>'}
        <strong>${esc(item?.name ?? r.label)}</strong>
        <span>${r.xp ? `+${r.xp} XP` : 'Unlocked'}</span></li>`;
    }).join('')}</ul>
    <p>Your rewards are already added to your progress.</p>`;
}

/** Lightweight menu entry: no server reads, no frame loop. */
export function mountDailyJourney(): { node: HTMLElement; stop: () => void } {
  const node = el<HTMLButtonElement>('<button class="journey-chip" type="button" aria-haspopup="dialog" aria-expanded="false"></button>');
  let modal: HTMLElement | undefined;
  let restoreInert: (() => void) | undefined;
  let timer = 0;
  let stopped = false;
  let refreshing = false;
  let revealing = false;
  let observedDay = localDayKey();

  function render() {
    if (stopped) return;
    const s = journeyStatus();
    node.innerHTML = cardMarkup(s);
    node.setAttribute('aria-label', `Daily Journey, ${s.streak} day streak, ${s.completedQuests} of 3 quests${s.pendingRewards.length ? `, ${s.pendingRewards.length} rewards to reveal` : ''}`);
    if (!modal) return;
    modal.querySelector<HTMLElement>('.journey-detail-body')!.innerHTML = detailMarkup(s);
    const reveal = modal.querySelector<HTMLButtonElement>('.journey-reveal-btn')!;
    // Keep the focused control in place until a reveal finishes.
    reveal.hidden = !revealing && s.pendingRewards.length === 0;
    reveal.disabled = revealing;
    const shown = modal.querySelector<HTMLElement>('.journey-revealed')!;
    modal.querySelector<HTMLElement>('.journey-reveal-wrap')!.hidden = reveal.hidden && shown.hidden;
    reveal.textContent = revealing ? 'Opening…' : `🎁 Reveal ${s.pendingRewards.length} reward${s.pendingRewards.length === 1 ? '' : 's'}`;
  }

  async function refresh() {
    if (stopped || refreshing) return;
    refreshing = true;
    observedDay = localDayKey();
    try { await refreshJourney(); }
    catch { /* Offline/local storage failures must not block the menu. */ }
    finally {
      refreshing = false;
      render();
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (stopped || document.hidden) return;
    // Update static text at most once a minute while visible. Rollover is lazy;
    // don't touch progression/storage at every countdown tick.
    delayTick();
  }

  function delayTick() {
    timer = window.setTimeout(() => {
      if (stopped || document.hidden) return;
      if (localDayKey() !== observedDay) void refresh();
      else if (modal) {
        const label = modal.querySelector<HTMLElement>('.journey-reset');
        if (label) label.textContent = resetLabel(journeyStatus());
      }
      delayTick();
    }, 60_000 - Date.now() % 60_000 + 40);
  }

  function onVisibility() {
    schedule();
    if (!document.hidden) void refresh();
  }

  function onFocus() {
    if (!document.hidden) void refresh();
  }

  function close(restoreFocus = true) {
    if (!modal) return;
    modal.remove();
    modal = undefined;
    restoreInert?.();
    restoreInert = undefined;
    node.setAttribute('aria-expanded', 'false');
    if (restoreFocus && node.isConnected) node.focus();
  }

  function open() {
    if (stopped || modal) return;
    const panel = el(`<div class="overlay journey-overlay" role="dialog" aria-modal="true" aria-labelledby="journey-title">
      <div class="card journey-card">
        <header class="journey-dialog-header">
          <div><p>YOUR DAILY DESTINATION</p><h2 id="journey-title">🗺️ Daily Journey</h2></div>
          <button class="iconbtn journey-close" type="button" data-act="close" aria-label="Close Daily Journey">✕</button>
        </header>
        <div class="journey-reveal-wrap">
          <button class="btn journey-reveal-btn" type="button" hidden></button>
          <section class="journey-revealed" tabindex="-1" aria-labelledby="journey-revealed-title" aria-live="polite" hidden></section>
        </div>
        <div class="journey-detail-body"></div>
        <button class="btn green" type="button" data-act="close">Done</button>
      </div>
    </div>`);
    modal = panel;
    document.body.appendChild(panel);
    const app = document.getElementById('app');
    if (app) {
      const previous = app.inert;
      app.inert = true;
      restoreInert = () => { app.inert = previous; };
    }
    node.setAttribute('aria-expanded', 'true');
    panel.addEventListener('click', e => {
      if (e.target === panel || (e.target as HTMLElement).closest('[data-act=close]')) close();
    });
    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Tab') {
        const targets = Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled):not([hidden])'));
        const first = targets[0];
        const last = targets[targets.length - 1];
        const active = document.activeElement;
        if (!first || !last) return;
        if (e.shiftKey && (active === first || !targets.some(el => el === active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    panel.querySelector<HTMLButtonElement>('.journey-reveal-btn')!.addEventListener('click', async () => {
      if (revealing) return;
      revealing = true;
      render();
      try {
        const rewards = await revealJourney();
        if (stopped || modal !== panel) return;
        if (rewards.length) {
          const reveal = panel.querySelector<HTMLElement>('.journey-revealed')!;
          reveal.innerHTML = revealMarkup(rewards);
          reveal.hidden = false;
          reveal.focus();
        }
      } catch {
        if (!stopped && modal === panel) toast('Could not reveal rewards. Try again.');
      } finally {
        revealing = false;
        render();
        // Keep keyboard focus inside the dialog if a pending reward disappeared.
        if (modal === panel && !panel.contains(document.activeElement)) panel.querySelector<HTMLElement>('.journey-close')!.focus();
      }
    });
    render();
    panel.querySelector<HTMLElement>('.journey-close')!.focus({ preventScroll: true });
    const s = journeyStatus();
    track('daily_journey_opened', { streak: s.streak, journey_days: s.journeyDays, completed_quests: s.completedQuests, pending_rewards: s.pendingRewards.length });
    void refresh();
  }

  node.addEventListener('click', open);
  const off = onProgress(render);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('focus', onFocus);
  render();
  schedule();
  void refresh();
  return {
    node,
    stop() {
      stopped = true;
      clearTimeout(timer);
      off();
      close(false);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      node.removeEventListener('click', open);
    },
  };
}
