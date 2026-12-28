// The in-game screen: player cards, board, controls, emotes, banners and the
// results overlay. Works the same for local and online sessions.

import { ChessPawn, ChevronRight, createElement, Delete, LogOut, Menu, Play, Route, RectangleHorizontal, RectangleVertical, SlidersHorizontal, Volume2, X } from 'lucide';
import { validTarget } from '../../shared/team';
import { premoveMode, project } from './premoves';
import { team, won, validate } from '../../shared/rules';
import { titleName } from '../../shared/achievements';
import { COLOR_NAMES, COLORS, EMOTES, type Emote, FATAL_ROOM_ERRORS, RECONNECT_MS } from '../../shared/protocol';
import { unlockedEmotes } from '../../shared/cosmetics';
import { awardGame, level } from '../progress';
import { playXp } from '../wardrobe';
import { hasAccessories } from '../../shared/accessories';
import { evolutionStage } from '../../shared/evolution';
import { pawnSvg } from './looks';
import { type Action, type GameState, distances, wallsPerPlayer } from '../../shared/rules';
import { UNDO_REPLY_MS, undoRefusalText } from '../../shared/undo';
import { analyticsEnabled, track } from '../analytics';
import { MatchAnalytics } from '../match-analytics';
import { MatchLifecycle, type RematchSource } from '../match-lifecycle';
import { uuid } from '../guest';
import { buzz, setMood, setSfx, sfx, sfxEnabled, startMusic } from '../audio';
import { watch } from '../replay';
import { share } from '../replay-pages';
import { publicationButton } from '../community';
import type { Session, SessionEvent, UndoPending } from '../session';
import { GM_TAG, el, esc, toast } from '../ui';
import { BoardView } from './board';
import '../taunt.css';
import '../quickchat.css';
import {
  COMBO_AT, ComboTracker, STICKERS, type Sticker, TAUNTS, TAUNT_EMOTES, TAUNT_MIN_STEPS, biggestDetour,
  moodForEmote, randomTaunt, wallImpact,
} from '../../shared/taunt';
import { TONES, type ToneId, moodForPhrase, toneOf } from '../../shared/quickchat';

const TRAY_TAB_KEY = 'qp.trayTab';
/** The desktop layout (style.css uses the same query): emotes sit in a side panel there. */
const DESKTOP = matchMedia('(min-width: 900px) and (min-aspect-ratio: 5/4)');
/** The room's rate limits (room.ts): a player every 1.2 s, a watcher every 3 s. */
const EMOTE_GAP_MS = 1200;
const WATCH_GAP_MS = 3000;
/** Which tray page was open last: 'emo' for emotes, or a quick-chat tone. */
function savedTab(): 'emo' | ToneId {
  try {
    const t = localStorage.getItem(TRAY_TAB_KEY);
    if (t === 'emo' || TONES.some((x) => x.id === t)) return t as 'emo' | ToneId;
  } catch { /* storage blocked */ }
  return 'emo';
}

/** How the match was started, for analytics. */
export type MatchKind = 'quick' | 'friends' | 'bot' | 'hotseat';

export interface GameScreenOpts {
  session: Session;
  kind: MatchKind;
  title: string;
  onExit(): void;
}

export class GameScreen {
  root: HTMLElement;
  private board: BoardView;
  private s: Session;
  private queue: Promise<void> = Promise.resolve();
  /** Set once the screen is gone: queued events and pending timers must not touch it. */
  private destroyed = false;
  private off: () => void;
  private raf = 0;
  private lastTick = -1;
  private overlay: HTMLElement | null = null;
  private tray: HTMLElement | null = null;
  /** Desktop: the emote + quick chat panel that stays open in the right column. */
  private docked: HTMLElement | null = null;
  private dockHandler = () => this.syncDock();
  private coolUntil = 0;
  private coolTimer = 0;
  private announcedTurn = -1;
  private tense = false;
  private heartbeat: number | null = null;
  private keyHandler = (e: KeyboardEvent) => this.onKey(e);
  // Analytics bookkeeping for the current match.
  private matchStart = 0;
  private readonly matchAnalytics = new MatchAnalytics();
  private readonly matchLifecycle = new MatchLifecycle();
  private offlineSince: number | null = null;
  private emotes = 0;
  private myTimeouts = 0;
  private tookOver = false;
  // Watching: knocked out of a 4-player game, or a spectator without a seat.
  private resigned = false;
  private announcedOut = false;
  private shownWatchers = -1;
  // Undo with the others' approval.
  private undoCard: HTMLElement | null = null;
  private undoShownFor = '';
  private undoAskedAt = 0;
  private undosAccepted = 0;
  // Taunting.
  private combos = new ComboTracker();
  private bubbles: Array<{ el: HTMLElement; seat: number; dy: number }> = [];
  private aiming: Sticker | null = null;
  private tauntChip: HTMLElement | null = null;
  /** Emotes sent from this screen, for the caller's analytics. */
  emotesSent = 0;
  /** A winner was shown while this screen was open. */
  sawResult = false;

  constructor(private opts: GameScreenOpts) {
    this.s = opts.session;
    const n = this.s.state.n;
    this.root = el(`
      <div class="game">
        <div class="topbar">
          <button class="iconbtn" data-act="menu" aria-label="Game menu" aria-haspopup="dialog"></button>
          <div class="roomcode"><span class="rc-title">${esc(opts.title)}</span><span class="watchers" role="status" hidden>👀 <b>0</b><span class="wl"> watching</span></span></div>
          ${this.s.state.formation && !this.s.watching ? '<button class="btn small white battle-ping" aria-pressed="false" data-act="ping">Ping</button>' : ''}
          <button class="iconbtn" data-act="emote" aria-label="Emotes">😀</button>
        </div>
        <div class="players ${n === 4 ? 'p4' : ''}"></div>
        <div class="boardwrap"><div class="vignette"></div></div>
        <div class="controls">
          <div class="planbar-slot" ${this.supportsPremoves && this.enabled ? '' : 'hidden'}>
            <div class="planbar" hidden>
              <button data-act="plan" hidden>Plan</button>
              <span class="sequence"></span>
              <button data-act="pop" aria-label="Remove last premove"></button>
              <button data-act="clear" aria-label="Clear premoves"></button>
            </div>
          </div>
          <dialog class="game-menu" aria-label="Game Menu">
            <header>
              <h2>Game Menu</h2>
              <button class="iconbtn" data-act="resume" aria-label="Close menu"></button>
            </header>
            <label>Sound Effects <input type="checkbox" role="switch" name="effects"></label>
            <label>Premove <input type="checkbox" role="switch" name="premoves"></label>
            <label>Include Walls <input type="checkbox" role="switch" name="walls"></label>
            ${this.s.mode === 'online' && !this.s.watching ? '<small>The turn timer keeps running.</small>' : ''}
            <button class="btn green" data-act="resume" autofocus>Resume</button>
            <button class="leave-game" data-act="confirm-leave">Leave Game</button>
          </dialog>
          <div class="actions">
            <button class="btn small white undo" data-act="undo" aria-label="Undo your last move" hidden>↩️<span class="lbl"> Undo</span><span class="ucount"></span></button>
            <div class="seg" role="group" aria-label="Action">
              <button data-act="move" class="on">🚶 Move</button>
              <button data-act="wall" class="wall">🧱 Wall <span class="wallcount"></span></button>
            </div>
            <button class="btn small white" data-act="rotate" aria-label="Rotate wall" hidden>↻<span class="lbl"> Rotate</span></button>
            <button class="btn small green" data-act="place" aria-label="Place wall" hidden>✓<span class="lbl"> Place</span></button>
          </div>
          <div class="hint-slot"><div class="hint"></div></div>
        </div>
        <div class="offline-pill">Reconnecting…</div>
      </div>`);
    const wrap = this.root.querySelector<HTMLElement>('.boardwrap')!;
    this.board = new BoardView(wrap, {
      onAction: (a) => this.input(a),
      onPlanTarget: target => {
        if (!this.queuing || this.locked) return false;
        const steps = this.plans[this.owner];
        const last = steps.at(-1);
        if (last && last.type === target.type && last.x === target.x && last.y === target.y &&
            (last.type === 'move' || (target.type === 'wall' && last.o === target.o))) {
          this.onButton('pop');
          return true;
        }
        return false;
      },
      onInvalid: (action) => {
        this.matchLifecycle.invalid(action);
        sfx.invalid(); buzz([20, 40, 20]);
      },
    });
    this.q('[data-act=menu]').append(createElement(Menu));
    this.q('.game-menu h2').prepend(createElement(SlidersHorizontal));
    this.q('.game-menu header button').append(createElement(X, { width: 20 }));
    this.q('.game-menu .green').prepend(createElement(Play, { width: 21, fill: 'currentColor' }));
    this.q('.leave-game').prepend(createElement(LogOut, { width: 18 }));
    const effects = this.q<HTMLInputElement>('[name=effects]');
    effects.parentElement!.prepend(createElement(Volume2));
    effects.onchange = () => {
      setSfx(effects.checked);
      sfx.click();
    };
    this.q('[data-act=pop]').append(createElement(Delete, { width: 19 }));
    this.q('[data-act=clear]').append(createElement(X, { width: 19 }));
    const enabled = this.q<HTMLInputElement>('[name=premoves]');
    const walls = this.q<HTMLInputElement>('[name=walls]');
    enabled.parentElement!.prepend(createElement(Route));
    walls.parentElement!.prepend(createElement(RectangleHorizontal));
    enabled.parentElement!.hidden = walls.parentElement!.hidden = !this.supportsPremoves;
    enabled.checked = this.enabled;
    walls.checked = this.includeWalls;
    walls.disabled = !this.enabled;
    enabled.onchange = walls.onchange = () => {
      this.enabled = enabled.checked;
      this.q('.planbar-slot').hidden = !this.enabled || !this.supportsPremoves;
      this.includeWalls = walls.checked;
      walls.disabled = !this.enabled;
      this.resetPlans();
      this.configureInput();
      this.setWallMode(false);
      try {
        localStorage.setItem('qp.premoves', String(this.enabled));
        localStorage.setItem('qp.premoveWalls', String(this.includeWalls));
      } catch { /* Session preferences still apply. */ }
    };
    document.addEventListener('visibilitychange', this.visibility);
    this.board.onDanger = (seat, steps) => this.onDanger(seat, steps);
    this.board.onPendingChange = (w) => {
      this.q('[data-act=place]').hidden = !w;
      this.updateHint();
    };

    this.root.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (this.aiming) {
        const card = t.closest<HTMLElement>('.pcard.target');
        if (card) { this.throwSticker(this.aiming, Number(card.dataset.seat)); this.stopAiming(); return; }
        if (!t.closest('[data-act]')) { this.stopAiming(); return; }
      }
      const b = t.closest<HTMLElement>('[data-act]');
      if (!b) return;
      this.onButton(b.dataset.act!);
    });
    window.addEventListener('keydown', this.keyHandler);
    this.off = this.s.on((e) => {
      // Observe authoritative accepted actions immediately rather than waiting behind
      // animation promises. This preserves the first-action and checkpoint timing.
      this.observeLifecycle(e);
      if (e.k === 'played') {
        this.pendingAnimations++;
        this.locked = true;
        clearTimeout(this.execution);
        if (e.auto) {
          this.plans[e.seat] = [];
          if (e.seat === this.s.viewSeat) this.planning = false;
        }
        // Keep the remaining route in place while the accepted action animates.
        if (e.seat === this.s.viewSeat && this.supportsPremoves) {
          const rest = this.plans[e.seat];
          this.board.showPlan(e.seat, rest, this.s.state.pawns[e.seat]);
          this.renderPlanBar(rest, false);
        }
      }
      if (e.k === 'undoAsk' || e.k === 'undone' || e.k === 'sync') this.resetPlans();
      this.queue = this.queue.then(() => (this.destroyed ? undefined : this.onEvent(e)));
    });

    this.board.setViewSeat(this.s.viewSeat, n, this.s.state.formation);
    this.board.setLooks(this.looks());
    void this.board.sync(this.s.state).then(() => { if (!this.destroyed) this.afterChange(true); });
    this.syncDock();
    DESKTOP.addEventListener('change', this.dockHandler);
    this.renderPlayers();
    this.updateWatchers();
    this.loop();
    this.beginMatch();
    startMusic('game');
    setMood('game');
    sfx.start();
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    return this.root.querySelector<T>(sel)!;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    clearTimeout(this.execution);
    document.removeEventListener('visibilitychange', this.visibility);
    this.endMatch('abandoned');
    this.off();
    cancelAnimationFrame(this.raf);
    if (this.heartbeat !== null) clearInterval(this.heartbeat);
    window.removeEventListener('keydown', this.keyHandler);
    DESKTOP.removeEventListener('change', this.dockHandler);
    window.clearTimeout(this.coolTimer);
    this.hideTauntChip();
    this.board.destroy();
    this.root.remove();
  }

  /** Online sessions report connectivity here. */
  setOnline(online: boolean) {
    this.q('.offline-pill').classList.toggle('on', !online);
    if (!online && this.offlineSince === null) {
      this.offlineSince = Date.now();
      this.resetPlans();
      this.board.setActiveSeat(null);
      track('connection_lost', this.matchProps());
    } else if (online && this.offlineSince !== null) {
      const offline = Date.now() - this.offlineSince;
      // After RECONNECT_MS the server lets a bot play this seat until we're back.
      if (offline >= RECONNECT_MS) this.tookOver = true;
      track('connection_restored', {
        ...this.matchProps(),
        offline_s: Math.round(offline / 1000),
        bot_took_over: offline >= RECONNECT_MS,
      });
      this.offlineSince = null;
      if (!this.locked) this.configureInput();
    }
  }

  // ------------------------------------------------------------ analytics

  private matchProps() {
    const s = this.s;
    const bots = s.seats.filter((x) => x.kind === 'bot');
    return {
      mode: this.opts.kind,
      online: s.mode === 'online',
      players: s.state.n,
      humans: s.seats.length - bots.length,
      bots: bots.length,
      bot_levels: [...new Set(bots.map((b) => b.level ?? 'medium'))].sort(),
      ...this.matchLifecycle.props,
    };
  }

  private beginMatch(rematch = false) {
    this.announcedOut = false;
    this.resigned = false;
    // A rematch may follow a level-up: rebuild the panel so new emotes show.
    if (this.docked) this.syncDock();
    // Watchers didn't play: main.ts tracks spectate_started / spectate_ended for them.
    if (this.s.watching) return;
    this.matchStart = Date.now();
    this.matchAnalytics.begin(this.s.state.winner === null);
    this.emotes = 0;
    this.undosAccepted = 0;
    this.myTimeouts = 0;
    this.tookOver = false;
    if (this.matchAnalytics.active) {
      if (analyticsEnabled) {
        try {
          const st = this.s.state;
          this.matchLifecycle.begin(uuid(), performance.now(), st.ply, st.n,
            rematch ? 'rematch' : st.ply > 0 ? 'rejoin' : 'initial');
        } catch { /* analytics must not prevent a game starting */ }
      }
      track('match_started', { ...this.matchProps(), rejoined: this.s.state.ply > 0 });
    }
  }

  private observeLifecycle(e: SessionEvent) {
    if (!analyticsEnabled || this.destroyed || !this.matchAnalytics.active || this.s.watching) return;
    try {
      if (e.k === 'played') {
        const seat = this.s.seats[e.seat];
        const local = this.s.viewSeat === null ? seat?.kind === 'local' : e.seat === this.s.viewSeat;
        const { first, progress } = this.matchLifecycle.played(
          e.before.ply, e.a.type, local, e.auto || !!seat?.takeover, performance.now(),
        );
        if (first) track('match_first_action', { ...this.matchProps(), ...first });
        if (progress) track('match_progress', { ...this.matchProps(), ...progress });
      } else if (e.k === 'error') {
        this.matchLifecycle.rejected(e.code);
      }
    } catch { /* gameplay must not depend on diagnostics */ }
  }

  private requestRematch(source: RematchSource) {
    if (analyticsEnabled && !this.s.watching) {
      const request = this.matchLifecycle.requestRematch(source, performance.now());
      if (request) track('rematch_requested', { ...this.matchProps(), ...request });
    }
    this.s.rematch();
  }

  private endMatch(how: 'finished' | 'abandoned') {
    const st = this.s.state;
    const me = this.s.viewSeat;
    const terminal = this.matchAnalytics.finish(how, st, me, this.resigned);
    if (!terminal) return;
    const { event, ...outcome } = terminal;
    this.matchLifecycle.finish(outcome.outcome, performance.now());
    const w = st.winner;
    const winner = w === null ? undefined : this.s.seats[w];
    track(event, {
      ...this.matchProps(),
      ...outcome,
      ...this.matchLifecycle.summary,
      winner_kind: winner ? (winner.kind === 'bot' ? 'bot' : 'human') : undefined,
      winner_bot_level: winner?.kind === 'bot' ? winner.level : undefined,
      knocked_out: me !== null && st.out[me],
      rounds: Math.ceil(st.ply / st.n),
      duration_s: Math.round((Date.now() - this.matchStart) / 1000),
      walls_used: me === null ? undefined : wallsPerPlayer(st.n) - st.wallsLeft[me],
      emotes: this.emotes,
      undos: this.undosAccepted,
      my_timeouts: this.myTimeouts,
      bot_took_over: this.tookOver,
    });
  }

  private enabled = preference('qp.premoves');
  private includeWalls = preference('qp.premoveWalls');
  private plans: Action[][] = [[], [], [], []];
  private planning = false;
  private locked = true;
  private pendingAnimations = 0;
  private execution?: number;
  private available = 0;

  private get owner() { return this.s.viewSeat ?? this.s.state.turn; }
  private get supportsPremoves() { return this.opts.kind !== 'hotseat' && !this.s.watching; }
  private get queuing() {
    return this.enabled && this.supportsPremoves && this.planning;
  }

  private visibility = () => {
    if (document.hidden) this.resetPlans();
    if (!this.locked) {
      this.configureInput();
      this.updateControls();
    }
  };

  private resetPlans() {
    clearTimeout(this.execution);
    this.plans = [[], [], [], []];
    this.planning = false;
    this.board.showPlan(0, []);
    this.q('.planbar').hidden = true;
  }

  private input(a: Action) {
    if (this.locked || this.s.undo || document.hidden) return;
    if (!this.queuing) {
      if (this.s.canAct(this.owner)) {
        this.plans[this.owner] = [];
        this.act(a);
      }
      return;
    }
    if (a.type === 'wall' && !this.includeWalls) return;
    this.plans[this.owner].push(a);
    sfx.select();
    this.configureInput();
    if (!this.available && this.board.wallMode) this.setWallMode(false);
    else this.updateControls();
  }

  private configureInput() {
    clearTimeout(this.execution);
    const st = this.s.state, seat = this.owner, steps = this.plans[seat];
    const player = this.s.seats[seat];
    if (this.locked || this.s.undo || this.s.watching || document.hidden || st.winner !== null ||
        st.out[seat] || player?.kind !== 'local' || player.takeover || this.offlineSince !== null) {
      this.board.setActiveSeat(null);
      this.board.showPlan(0, []);
      this.q('.planbar').hidden = true;
      return;
    }
    const { board, valid } = project(st, seat, steps);
    if (valid < steps.length) {
      const count = steps.length - valid;
      toast(count + (count === 1 ? ' premove' : ' premoves') + ' cancelled · board changed');
      steps.length = valid;
    }
    const mine = this.s.canAct(seat);
    const mode = premoveMode(mine, this.queuing, steps.length);
    this.available = this.queuing ? (this.includeWalls ? board.wallsLeft[seat] : 0) : st.wallsLeft[seat];
    this.board.setActiveSeat(mode.interactive ? seat : null, this.queuing ? board : undefined, !this.queuing || this.includeWalls);
    this.board.showPlan(seat, steps);
    this.renderPlanBar(steps, mine);
    if (mode.execute) {
      const ply = st.ply;
      this.execution = window.setTimeout(() => {
        if (this.destroyed || this.locked || document.hidden || this.s.state.ply !== ply ||
            !this.s.canAct(seat) || !steps.length || this.s.seats[seat].takeover) return;
        if (validate(this.s.state, seat, steps[0])) {
          steps.length = 0;
          this.configureInput();
          this.updateControls();
          return;
        }
        this.act(steps.shift()!);
      }, 250);
    }
  }

  private renderPlanBar(steps: Action[], mine: boolean) {
    const bar = this.q('.planbar');
    bar.hidden = !this.supportsPremoves || !this.enabled || (this.locked && !steps.length);
    bar.classList.toggle('editing', this.queuing);
    const plan = this.q('[data-act=plan]');
    plan.hidden = this.locked;
    const play = this.queuing && steps.length > 0;
    plan.classList.toggle('ready', play);
    const icon = play ? Play : this.planning ? X : Route;
    plan.replaceChildren(createElement(icon, { width: 18, height: 18, 'stroke-width': 2.5 }),
      premoveMode(mine, this.queuing, steps.length).label);
    this.q('[data-act=pop]').hidden = !steps.length;
    this.q('[data-act=clear]').hidden = !steps.length;
    const sequence = this.q('.sequence');
    sequence.replaceChildren();
    if (steps.length) {
      steps.slice(0, 4).forEach((step, index) => {
        const button = document.createElement('button');
        button.className = step.type;
        const action = step.type === 'move' ? 'pawn' : step.o === 'h' ? 'horizontal wall' : 'vertical wall';
        button.title = 'Highlight premove ' + (index + 1) + ' · ' + action;
        if (index) sequence.append(createElement(ChevronRight, { width: 12, height: 16 }));
        const icon = step.type === 'move' ? ChessPawn : step.o === 'h' ? RectangleHorizontal : RectangleVertical;
        button.append(createElement(icon, { width: 17, height: 17 }));
        button.onclick = () => this.board.highlightPlan(index);
        sequence.append(button);
      });
      const count = document.createElement('b');
      count.setAttribute('role', 'status');
      count.textContent = String(steps.length);
      count.title = steps.length + ' queued';
      count.setAttribute('aria-label', count.title);
      sequence.append(count);
    }
  }

  private act(a: Action) {
    clearTimeout(this.execution);
    this.locked = true;
    this.planning = false;
    sfx.select();
    this.board.setActiveSeat(null); // lock input until the move resolves
    this.s.act(a);
    if (this.s.mode === 'local') return;
    // If the server rejects the move, the error event re-enables input.
  }

  private async onEvent(e: SessionEvent) {
    switch (e.k) {
      case 'marks': this.board.drawMarks(e.marks); break;
      case 'played': {
        if (e.auto) {
          this.banner(`${this.nameOf(e.seat)} ran out of time!`, 'Auto move', e.seat);
          sfx.timeout();
          if (e.seat === this.s.viewSeat) {
            this.myTimeouts++;
            track('turn_timed_out', { ...this.matchProps(), count: this.myTimeouts });
          }
        }
        this.hideTauntChip();
        await this.board.play(e.seat, e.a, this.s.state);
        this.pendingAnimations--;
        if (this.pendingAnimations || this.destroyed) break;
        this.afterChange(false);
        if (!this.s.state.formation && e.a.type === 'wall' && !e.auto) this.offerTaunt(e.seat, e.before);
        break;
      }
      case 'sync':
        // A sync to a fresh board is a rematch: close the old match, open a new one.
        if (this.s.state.ply === 0 && this.s.state.winner === null && !this.matchAnalytics.active) this.beginMatch(true);
        this.closeOverlay();
        this.board.setViewSeat(this.s.viewSeat, this.s.state.n, this.s.state.formation);
        this.board.setLooks(this.looks());
        await this.board.sync(this.s.state);
        this.afterChange(true);
        break;
      case 'emote':
        if (e.seat < 0) this.showWatcherEmote(e.e, e.name ?? 'Someone');
        else this.showEmote(e.seat, e.e);
        break;
      case 'throw':
        this.showThrow(e.seat, e.s, e.to, e.name);
        break;
      case 'error':
        if (['illegal_move', 'illegal_wall', 'no_walls_left', 'stale', 'not_your_turn'].includes(e.code)) {
          this.resetPlans();
          sfx.invalid();
          toast(e.message.includes('_') ? 'Not allowed!' : e.message);
          this.afterChange(false);
        } else if (e.code.startsWith('undo_')) {
          sfx.invalid();
          toast(undoRefusalText(e.code));
          this.updateControls();
        } else if (FATAL_ROOM_ERRORS.includes(e.code)) {
          toast(e.message);
          this.opts.onExit();
        }
        break;
      case 'undoAsk':
        this.gameMenu.close();
        // The game is frozen while the others decide.
        this.board.cancelPending();
        this.board.setActiveSeat(null);
        this.renderUndo();
        this.updateControls();
        break;
      case 'undone':
        await this.onUndone(e.seat, e.voters);
        break;
      case 'undoNo':
        this.onUndoNo(e.seat, e.by, e.reason);
        break;
      case 'room':
        if (this.s.seats[this.owner]?.takeover) {
          this.resetPlans();
          this.board.setActiveSeat(null);
        }
        this.board.setLooks(this.looks());
        this.renderUndo();
        this.updateWatchers();
        this.renderPlayers();
        this.updateResults();
        this.updateControls();
        break;
    }
  }

  private afterChange(fresh: boolean) {
    if (this.destroyed) return;
    const st = this.s.state;
    const ping = this.root.querySelector<HTMLButtonElement>('.battle-ping');
    if (ping && this.s.viewSeat !== null) {
      ping.disabled = st.winner !== null || st.out[this.s.viewSeat];
      if (ping.disabled) this.setPing(false);
    }
    this.renderPlayers();
    if (st.winner !== null) {
      this.gameMenu.close();
      this.resetPlans();
      this.board.setActiveSeat(null);
      this.updateControls();
      this.sawResult = true;
      if (!this.overlay) this.showResults();
      return;
    }
    this.checkKnockedOut();
    const canAct = this.s.canAct(st.turn);
    this.locked = this.pendingAnimations > 0;
    // An empty editor opened while waiting must not intercept the first live move.
    if (canAct && this.announcedTurn !== st.ply && !this.plans[this.owner].length) this.planning = false;
    this.configureInput();
    // On touch screens every turn starts in Move, so a stray tap can't drop a wall.
    const newTurn = this.announcedTurn !== st.ply;
    const resetToMove = newTurn && this.board.wallMode && matchMedia('(pointer: coarse)').matches;
    if (resetToMove || (this.available <= 0 && this.board.wallMode)) this.setWallMode(false);
    this.updateControls();
    if (newTurn) {
      this.announcedTurn = st.ply;
      if (canAct) {
        sfx.yourTurn();
        if (this.s.viewSeat === null) {
          this.banner(`${this.nameOf(st.turn)}'s turn`, `${COLOR_NAMES[st.turn]}`, st.turn);
        } else if (!fresh || st.ply === 0) {
          this.banner('Your turn!', '', st.turn);
        }
        buzz(15);
      }
    }
    this.updateTension();
  }

  /** Knocked out of a game that goes on (4 players): say so once, then keep watching. */
  private checkKnockedOut() {
    const st = this.s.state;
    const me = this.s.viewSeat;
    if (me === null || !st.out[me] || st.winner !== null || this.announcedOut) return;
    this.announcedOut = true;
    this.closeOverlay();
    this.setWallMode(false);
    this.banner(this.resigned ? 'You gave up' : "You're out!", 'Keep watching 👀', me);
    sfx.timeout();
    track('player_knocked_out', {
      ...this.matchProps(),
      reason: this.resigned ? 'resigned' : 'timeouts',
      players_left: st.out.filter((o) => !o).length,
      rounds: Math.ceil(st.ply / st.n),
    });
  }

  /** The topbar "👀 3 watching" pill. */
  private updateWatchers() {
    const n = this.s.spectators;
    if (n === this.shownWatchers) return;
    const pill = this.q('.watchers');
    pill.hidden = n <= 0;
    pill.querySelector('b')!.textContent = String(n);
    if (n > this.shownWatchers && this.shownWatchers >= 0) this.bumpWatchers();
    this.shownWatchers = n;
  }

  private bumpWatchers() {
    this.q('.watchers').animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.25) rotate(-4deg)' }, { transform: 'scale(1)' }],
      { duration: 420, easing: 'cubic-bezier(.2, 1.6, .4, 1)' },
    );
  }

  private updateTension() {
    const st = this.s.state;
    const d = distances(st);
    const hot = st.winner === null && d.some((x, i) => !st.out[i] && x >= 0 && x <= 2);
    if (hot !== this.tense) {
      this.tense = hot;
      setMood(hot ? 'tense' : 'game');
      this.q('.vignette').classList.toggle('on', hot && this.threatToMe());
      if (hot) {
        if (this.heartbeat === null) this.heartbeat = window.setInterval(() => sfx.heartbeat(), 1100);
      } else if (this.heartbeat !== null) {
        clearInterval(this.heartbeat);
        this.heartbeat = null;
      }
    } else if (hot) {
      this.q('.vignette').classList.toggle('on', this.threatToMe());
    }
  }

  /** An opponent of the local viewer is about to win. */
  private threatToMe(): boolean {
    const st = this.s.state;
    const d = distances(st);
    return d.some((x, i) => !st.out[i] && x >= 0 && x <= 2 && i !== this.s.viewSeat
      && (this.s.viewSeat !== null || this.s.seats.some((s) => s.kind === 'local')));
  }

  private onDanger(seat: number, steps: number) {
    const mine = seat === this.s.viewSeat;
    sfx.danger();
    this.board.punch(0.05);
    buzz([40, 60, 40]);
    if (steps === 1) {
      this.banner(mine ? 'ONE STEP TO GO!' : `${this.nameOf(seat)} is ONE step away!`, mine ? 'Go go go!' : 'Block them!', seat);
    } else {
      this.banner(mine ? 'Almost there!' : 'DANGER!', mine ? `${steps} steps to go` : `${this.nameOf(seat)} is ${steps} steps away`, seat);
    }
  }

  private looks() { return this.s.seats.map((x) => x.cos); }

  private avatar(seat: number, cls = '', distance = 0) {
    const wear = this.s.seats[seat]?.cos;
    const hat = wear?.hat;
    if ((cls !== 'big' || this.s.state.formation) && (!hat || hat === 'classic') && !hasAccessories(wear) && !wear?.skin && !wear?.aura) return `<div class="avatar c${seat} ${cls}"></div>`;
    return `<div class="avatar-hat ${cls}">${pawnSvg(COLORS[seat], hat, { tight: true, wear, preview: cls === 'big' ? 'victory' : undefined, form: evolutionStage(distance, hat === 'adaptation' ? won(this.s.state, seat) : this.s.state.winner === seat) })}</div>`;
  }

  private nameOf(seat: number) {
    if (seat === this.s.viewSeat) return 'You';
    return this.s.seats[seat]?.name ?? COLOR_NAMES[seat];
  }

  private renderPlayers() {
    const st = this.s.state;
    const d = distances(st);
    const max = wallsPerPlayer(st.n);
    const wrap = this.q('.players');
    wrap.innerHTML = this.s.seats.map((seat, i) => {
      const tags: string[] = [];
      if (seat.gm) tags.push(GM_TAG);
      if (i === this.s.viewSeat) tags.push('<span class="tag host">YOU</span>');
      if (seat.kind === 'bot') tags.push(`<span class="tag bot">BOT${seat.level ? ' · ' + seat.level : ''}</span>`);
      if (seat.takeover) tags.push('<span class="tag bot">BOT TAKEOVER</span>');
      else if (!seat.connected) tags.push('<span class="tag off">OFFLINE</span>');
      if (seat.timeouts > 0) tags.push(`<span class="tag off">⏰ ${seat.timeouts}/3</span>`);
      const pips = Array.from({ length: max }, (_, k) => `<i class="${k < st.wallsLeft[i] ? '' : 'used'}"></i>`).join('');
      const hot = d[i] >= 0 && d[i] <= 2;
      return `
        <div class="pcard ${st.turn === i && st.winner === null ? 'turn' : ''} ${st.out[i] ? 'out' : ''} ${hot ? 'hot' : ''} ${this.aiming && this.throwTargets().includes(i) ? 'target' : ''}"
             data-seat="${i}" style="--c:${COLORS[i]}">
          ${this.avatar(i, '', d[i])}
          <div class="info">
            <div class="pname">${st.formation ? `<span class="team-label ${team(st.formation, i)}">${team(st.formation, i)}</span>` : ''}${esc(seat.name)}${titleName(seat.cos?.title) ? ' · ' + titleName(seat.cos?.title) : ''}</div>
            <div class="meta"><span class="pips" title="${st.wallsLeft[i]} walls left">${pips}</span>
              <span class="steps">${st.out[i] ? 'OUT' : `🏁 ${d[i]}`}</span>${tags.join('')}</div>
          </div>
          <svg class="timer ${this.s.turnDeadline ? 'on' : ''}" viewBox="0 0 26 26">
            <circle class="bgc" cx="13" cy="13" r="10"/><circle class="fg" cx="13" cy="13" r="10"
              stroke-dasharray="62.83" stroke-dashoffset="0"/><text x="13" y="13"></text>
          </svg>
        </div>`;
    }).join('');
    this.refreshDock();
  }

  private updateControls() {
    const st = this.s.state;
    const mineNow = st.winner === null && !this.s.undo && !st.out[this.owner] && (this.s.canAct(st.turn) || this.queuing);
    const seg = this.q('.controls .seg');
    seg.style.visibility = mineNow ? 'visible' : 'hidden';
    const left = this.available;
    this.q('.wallcount').textContent = `×${left}`;
    this.q<HTMLButtonElement>('[data-act=wall]').disabled = left <= 0;
    this.q('[data-act=rotate]').hidden = !(mineNow && this.board.wallMode);
    if (!mineNow) this.q('[data-act=place]').hidden = true;
    // Hidden while placing a wall, so the row never gets too wide for a phone.
    const undoSeat = st.winner === null && !(mineNow && this.board.wallMode) ? this.s.undoSeat() : null;
    const undo = this.q<HTMLButtonElement>('[data-act=undo]');
    undo.hidden = undoSeat === null;
    if (undoSeat !== null) {
      const left = this.s.undosLeft(undoSeat);
      undo.querySelector('.ucount')!.textContent = String(left);
      // Pass & play: say whose move it would take back.
      undo.style.setProperty('--uc', COLORS[undoSeat]);
      undo.querySelector('.lbl')!.textContent = mineNow ? ' Undo' : ' Undo my move';
      undo.title = `Ask to undo ${this.s.viewSeat === null ? `${this.nameOf(undoSeat)}'s` : 'your'} last move (${left} left)`;
    }
    // Not my turn: the Move/Wall switch is hidden, so the Undo button takes its place.
    this.q('.controls .actions').classList.toggle('waiting', !mineNow && (undoSeat !== null || (this.enabled && this.supportsPremoves)));
    this.updateHint();
  }

  private updateHint() {
    const st = this.s.state;
    const hint = this.q('.hint');
    delete hint.dataset.turn;
    if (st.winner !== null) { hint.textContent = ''; return; }
    const u = this.s.undo;
    if (u) {
      const waiting = u.voters.filter((v) => !u.yes.includes(v)).map((v) => this.nameOf(v));
      hint.textContent = u.seat === this.s.viewSeat
        ? `⏪ Asking to undo… waiting for ${waiting.join(', ')}`
        : `⏪ ${this.nameOf(u.seat)} asked to undo`;
      return;
    }
    if (this.queuing && !st.out[this.owner]) {
      hint.dataset.turn = 'plan';
      hint.textContent = this.s.canAct(this.owner)
        ? 'Planning mode · Your turn' : 'Planning mode · Moves play on your turn';
      return;
    }
    if (!this.s.canAct(st.turn)) {
      const who = this.s.seats[st.turn];
      const wait = who?.kind === 'bot' || who?.takeover ? `${who.name} is thinking…` : `Waiting for ${who?.name ?? '…'}…`;
      const me = this.s.viewSeat;
      if (this.s.watching) hint.textContent = `👀 Watching · ${wait}`;
      else if (me !== null && st.out[me]) hint.textContent = `👀 You're out · ${wait}`;
      else if (this.enabled && this.supportsPremoves) {
        hint.dataset.turn = 'waiting';
        hint.textContent = this.nameOf(st.turn) + '’s turn';
      } else hint.textContent = wait;
      return;
    }
    if (this.supportsPremoves && this.enabled) hint.dataset.turn = 'mine';
    const touch = matchMedia('(pointer: coarse)').matches;
    if (this.board.wallMode) {
      hint.textContent = touch ? 'Tap a spot to preview, tap again (or ✓) to place' : 'Click to place · right-click or R to rotate';
    } else {
      hint.textContent = touch ? 'Tap a glowing cell to move' : 'Click a glowing cell · hover a groove to place a wall';
    }
  }

  private setWallMode(on: boolean) {
    this.board.setWallMode(on);
    this.q('[data-act=move]').classList.toggle('on', !on);
    this.q('[data-act=wall]').classList.toggle('on', on);
    this.updateControls();
  }

  private setPing(on: boolean) {
    const button = this.q('.battle-ping');
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? 'Cancel ping' : 'Ping';
    this.board.ping = on ? (target) => {
      this.setPing(false);
      if (this.s.viewSeat === null || !validTarget(this.s.state, this.s.viewSeat, target)) {
        toast('Invalid ping. Check the wall position and team supply.'); return;
      }
      this.s.mark?.(target);
    } : undefined;
    if (on) toast('Tap a square, pawn or wall gap. Hints are numbered; repeat to remove.');
  }

  private get gameMenu() { return this.q<HTMLDialogElement>('.game-menu'); }

  private onButton(act: string) {
    if (act === 'ping') { this.setPing(!this.board.ping); return; }
    if (this.board.ping) this.setPing(false);
    switch (act) {
      case 'menu':
        this.closeTray();
        this.stopAiming();
        this.q<HTMLInputElement>('[name=effects]').checked = sfxEnabled();
        this.gameMenu.showModal();
        sfx.click();
        break;
      case 'resume':
        this.gameMenu.close();
        sfx.click();
        break;
      case 'confirm-leave':
        this.gameMenu.close();
        this.confirmLeave();
        break;
      case 'plan':
      case 'pop':
      case 'clear': {
        if (this.locked || !this.supportsPremoves || !this.enabled) return;
        const steps = this.plans[this.owner];
        if (act === 'plan') this.planning = !this.planning;
        else if (act === 'pop') steps.pop();
        else steps.length = 0;
        this.configureInput();
        this.setWallMode(false);
        break;
      }
      case 'move': sfx.click(); this.setWallMode(false); break;
      case 'wall': sfx.click(); this.setWallMode(true); break;
      case 'rotate': this.board.rotateWall(); break;
      case 'place': this.board.confirmPending(); break;
      case 'emote': this.stopAiming(); this.toggleTray(); break;
      case 'taunt': this.sendTaunt(); break;
      case 'aim-cancel': this.stopAiming(); break;
      case 'replay': if (this.s.recording) watch(this.s.recording, this.s, () => this.requestRematch('replay')); break;
      case 'rematch':
        sfx.click();
        this.requestRematch('results');
        if (this.s.mode === 'local') this.closeOverlay();
        else this.updateResults();
        break;
      case 'exit': sfx.click(); this.opts.onExit(); break;
      case 'resign':
        sfx.click();
        this.closeOverlay();
        this.resigned = true;
        this.s.resign();
        break;
      case 'stay': sfx.click(); this.closeOverlay(); break;
      case 'undo': this.askUndo(); break;
      case 'undo-yes': this.answerUndo(true); break;
      case 'undo-no': this.answerUndo(false); break;
      case 'leave':
        sfx.click();
        this.matchAnalytics.confirmLeave(this.s.state, this.s.viewSeat);
        this.opts.onExit();
        break;
    }
  }

  private onKey(e: KeyboardEvent) {
    if (this.gameMenu.open) return;
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === 'r' || k === ' ') { e.preventDefault(); this.board.rotateWall(); }
    if (k === 'w' && this.available) this.setWallMode(!this.board.wallMode);
    if (k === 'm') this.setWallMode(false);
    if (k === 'backspace' && this.plans[this.owner].length) { e.preventDefault(); this.onButton('pop'); }
    if (k === 'escape') {
      if (this.plans[this.owner].length) this.onButton('clear');
      this.board.cancelPending();
      this.setWallMode(false);
      this.stopAiming();
    }
    if (k === 'enter') this.board.confirmPending();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); this.askUndo(); }
  }

  // ------------------------------------------------------------------ undo

  private askUndo() {
    const seat = this.s.undoSeat();
    if (seat === null || this.s.undo) return;
    sfx.click();
    this.board.cancelPending();
    this.s.requestUndo();
    // Online, who must answer is only known once the room replies.
    const pending = this.s.undo as UndoPending | null;
    track('undo_requested', {
      ...this.matchProps(),
      undos_left: this.s.undosLeft(seat),
      voters: this.s.mode === 'local' ? pending?.voters.length ?? 0 : undefined,
      rounds: Math.ceil(this.s.state.ply / this.s.state.n),
    });
    this.updateControls();
  }

  private answerUndo(yes: boolean) {
    const u = this.s.undo;
    if (!u || !this.undoCard) return;
    if (yes) sfx.select(); else sfx.click();
    track('undo_answered', {
      ...this.matchProps(), accepted: yes, response_ms: Date.now() - this.undoAskedAt,
    });
    this.undoCard.classList.add('answered');
    this.undoCard.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    this.s.replyUndo(yes);
  }

  /** The "X wants to undo" card for the players who must answer. */
  private renderUndo() {
    const u = this.s.undo;
    const mine = this.s.undoVotersHere();
    const req = u ? `${u.seat}:${u.deadline}` : '';
    const key = u ? `${req}:${mine.join(',')}` : '';
    this.updateHint();
    if (key === this.undoShownFor) return;
    const fresh = !this.undoShownFor.startsWith(`${req}:`) && !!u;
    this.undoShownFor = key;
    this.undoCard?.remove();
    this.undoCard = null;
    if (!u || !fresh) return;
    if (!mine.length) {
      // Watchers, and the player who asked: a short heads-up, the hint carries the wait.
      if (u.seat !== this.s.viewSeat) this.banner(`${this.nameOf(u.seat)} wants to undo`, '⏪', u.seat);
      sfx.undoAsk();
      return;
    }
    this.undoAskedAt = Date.now();
    this.closeTray();
    const who = this.nameOf(u.seat);
    const to = this.s.viewSeat === null ? `${mine.map((v) => this.nameOf(v)).join(' & ')}, ` : '';
    this.undoCard = el(`
      <div class="undo-ask" role="alertdialog" aria-label="Undo request" style="--uc:${COLORS[u.seat]}">
        <div class="ua-top"><div class="avatar c${u.seat}"></div><div>
          <b>${esc(who)} wants to undo!</b>
          <small>${esc(to)}${to ? 'let' : 'Let'} them take back their last move?</small>
        </div></div>
        <div class="ua-btns">
          <button class="btn small red" data-act="undo-no">✗ No</button>
          <button class="btn small green" data-act="undo-yes">✓ OK</button>
        </div>
        ${u.deadline !== null ? '<div class="ua-bar"><i></i></div>' : ''}
      </div>`);
    this.q('.boardwrap').appendChild(this.undoCard);
    sfx.undoAsk();
    buzz([20, 40, 20]);
  }

  private closeTray() {
    this.tray?.remove();
    this.tray = null;
  }

  private async onUndone(seat: number, voters: number[]) {
    this.renderUndo();
    const st = this.s.state;
    const mine = seat === this.s.viewSeat || (this.s.viewSeat === null && this.s.seats[seat]?.kind === 'local');
    if (mine) this.undosAccepted++;
    if (mine) {
      track('undo_resolved', { ...this.matchProps(), result: 'accepted', undos_left: this.s.undosLeft(seat) });
    }
    const said = voters.length === 0 ? 'Bots said OK 👍'
      : voters.length === 1 ? `${this.nameOf(voters[0])} said OK 👍` : 'Everyone said OK 👍';
    this.banner('⏪ REWIND!', said, seat);
    sfx.rewind();
    buzz([30, 30, 30, 30, 60]);
    const wrap = this.q('.boardwrap');
    wrap.classList.remove('rewinding');
    void wrap.offsetWidth; // restart the CSS animation
    wrap.classList.add('rewinding');
    window.setTimeout(() => wrap.classList.remove('rewinding'), 900);
    this.board.setActiveSeat(null);
    await this.board.rewind(st);
    // The same ply comes round again: announce the turn afresh.
    this.announcedTurn = -1;
    this.afterChange(false);
  }

  private onUndoNo(seat: number, by: number | null, reason: 'declined' | 'timeout' | 'cancelled') {
    this.renderUndo();
    const mine = seat === this.s.viewSeat || (this.s.viewSeat === null && this.s.seats[seat]?.kind === 'local');
    if (mine) track('undo_resolved', { ...this.matchProps(), result: reason, undos_left: this.s.undosLeft(seat) });
    const sub = reason === 'timeout' ? 'No answer in time' : reason === 'cancelled' ? 'Called off'
      : by === null ? 'Not this time' : `${this.nameOf(by)} said no`;
    this.banner(mine && this.s.viewSeat !== null ? 'Undo denied!' : 'No undo', sub, by ?? seat);
    sfx.nope();
    if (mine) buzz([40, 30, 40]);
    this.afterChange(false);
  }

  private toggleTray() {
    if (this.docked) return; // desktop: the panel is always open
    if (this.tray) { this.tray.remove(); this.tray = null; return; }
    sfx.click();
    this.tray = this.buildTray(false);
    const anchor = this.q('[data-act=emote]');
    this.tray.style.setProperty('--tray-top', `${anchor.offsetTop + anchor.offsetHeight + 8}px`);
    this.root.appendChild(this.tray);
  }

  /** Desktop gets the tray as an always-open panel in the right column; phones keep the 😀 popup. */
  private syncDock() {
    if (this.destroyed) return;
    if (DESKTOP.matches) {
      this.closeTray();
      const old = this.docked;
      this.docked = this.buildTray(true);
      if (old) old.replaceWith(this.docked);
      else this.q('.controls').appendChild(this.docked);
      if (Date.now() < this.coolUntil) this.docked.classList.add('cool');
      this.refreshDock();
    } else if (this.docked) {
      this.docked.remove();
      this.docked = null;
    }
  }

  /** The throw row in the panel follows who can still be hit. */
  private refreshDock() {
    this.docked?.querySelector<HTMLElement>('.tray-throw')?.toggleAttribute('hidden', this.throwTargets().length === 0);
  }

  /** Online the server drops sends that come too fast, so the panel shows the wait. */
  private startCooldown() {
    if (this.s.mode !== 'online') return;
    const ms = this.s.watching || this.s.sender() < 0 ? WATCH_GAP_MS : EMOTE_GAP_MS;
    this.coolUntil = Date.now() + ms;
    const p = this.docked;
    if (!p) return;
    p.classList.add('cool');
    p.style.setProperty('--cd', `${ms}ms`);
    const bar = p.querySelector<HTMLElement>('.tray-cd');
    if (bar) { bar.classList.remove('run'); void bar.offsetWidth; bar.classList.add('run'); }
    window.clearTimeout(this.coolTimer);
    this.coolTimer = window.setTimeout(() => this.docked?.classList.remove('cool'), ms);
  }

  private buildTray(docked: boolean): HTMLElement {
    const all: Emote[] = [...EMOTES, ...unlockedEmotes(level())];
    const cheeky = new Set<string>(TAUNT_EMOTES);
    // Plain-text emotes (like GG) get a smaller font so they fit the tile.
    const btn = (e: string) => {
      const cls = ['emo', /^[\x20-\x7e]+$/.test(e) ? 'txt' : '', cheeky.has(e) ? 'cheeky' : ''].filter(Boolean).join(' ');
      return `<button data-e="${e}" class="${cls}">${e}</button>`;
    };
    // The panel always has the row and hides it when nobody can be hit; the popup is built fresh each time.
    const throws = docked || this.throwTargets().length > 0
      ? `<div class="tray-throw"><span class="tt-lbl">Throw</span>${STICKERS.map((x) =>
        `<button data-sticker="${x}" aria-label="Throw ${x === '🍅' ? 'a tomato' : 'a poop'}">${x}</button>`).join('')}</div>`
      : '';
    // Tabs: the emote grid, then one page of ready-made speech bubbles per tone.
    const tabs = `<div class="tray-tabs" role="tablist">
      <button data-tab="emo" role="tab" aria-label="Emotes">😀</button>
      ${TONES.map((t) => `<button data-tab="${t.id}" role="tab" aria-label="${t.label}" style="--tc:${t.color}">
        <span>${t.icon}</span><small>${t.label}</small></button>`).join('')}
    </div>`;
    const pages = TONES.map((t) => `<div class="tray-say" data-page="${t.id}" style="--tc:${t.color}">
      ${t.phrases.map((p) => `<button data-e="${esc(p)}">${esc(p)}</button>`).join('')}</div>`).join('');
    const cd = docked ? '<i class="tray-cd"></i>' : '';
    const tray = el(`<div class="emote-tray ${all.length > 8 ? 'more' : ''} ${docked ? 'docked' : ''}">${cd}${throws}${tabs}${all.map(btn).join('')}${pages}</div>`);
    if (docked) tray.setAttribute('aria-label', 'Emotes and quick chat');
    const show = (tab: 'emo' | ToneId) => {
      tray.dataset.view = tab;
      tray.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => {
        b.classList.toggle('on', b.dataset.tab === tab);
        b.setAttribute('aria-selected', String(b.dataset.tab === tab));
      });
      tray.querySelectorAll<HTMLElement>('[data-page]').forEach((pg) => { pg.hidden = pg.dataset.page !== tab; });
      try { localStorage.setItem(TRAY_TAB_KEY, tab); } catch { /* storage blocked */ }
    };
    if (this.s.state.formation) {
      tray.querySelectorAll('.tray-tabs,.tray-say').forEach(el => el.remove());
      tray.dataset.view = 'emo';
    } else show(savedTab());
    tray.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement;
      const tab = t.closest<HTMLElement>('[data-tab]');
      if (tab) {
        ev.stopPropagation();
        sfx.click();
        show(tab.dataset.tab as 'emo' | ToneId);
        return;
      }
      const st = t.closest<HTMLElement>('[data-sticker]');
      const b = st ? null : t.closest<HTMLElement>('[data-e]');
      if (!st && !b) return;
      if (Date.now() < this.coolUntil) {
        ev.stopPropagation();
        sfx.invalid();
        tray.classList.remove('nudge');
        void tray.offsetWidth;
        tray.classList.add('nudge');
        return;
      }
      if (st) {
        ev.stopPropagation();
        this.closeTray();
        this.startThrow(st.dataset.sticker as Sticker);
        return;
      }
      this.sendEmote(b!.dataset.e as Emote, toneOf(b!.dataset.e!) ? 'say' : 'tray');
      this.closeTray();
    });
    return tray;
  }

  private sendEmote(e: Emote, from: 'tray' | 'taunt' | 'say', as?: number) {
    this.s.emote(e, as);
    this.startCooldown();
    this.emotes++;
    this.emotesSent++;
    const me = this.s.viewSeat;
    track(from === 'taunt' ? 'taunt_sent' : from === 'say' ? 'phrase_sent' : 'emote_sent', {
      ...this.matchProps(), emote: e, tone: toneOf(e)?.id, finished: this.s.state.winner !== null,
      spectator: this.s.watching, knocked_out: me !== null && this.s.state.out[me],
    });
  }

  private showEmote(seat: number, e: string) {
    const n = this.combos.hit(String(seat), e, Date.now());
    const combo = n >= COMBO_AT;
    const tone = toneOf(e);
    const text = !!tone || /^[\x20-\x7e]/.test(e) || (TAUNTS as readonly string[]).includes(e);
    const nice = tone?.id === 'support' || tone?.id === 'amazed' || tone?.id === 'chat';
    if (combo) sfx.combo(n);
    else if (nice) sfx.emote();
    else if (text || TAUNT_EMOTES.includes(e as never)) sfx.taunt();
    else sfx.emote();
    const wrap = this.q('.boardwrap');
    const pos = this.board.pawnScreenPos(seat);
    if (pos) {
      // A new bubble from the same pawn replaces the old one, so a combo doesn't stack up.
      this.bubbles = this.bubbles.filter((x) => {
        if (x.seat !== seat) return true;
        x.el.remove();
        return false;
      });
      const say = tone ? `say tone-${tone.id}` : '';
      const tint = tone ? `;--tc:${tone.color}` : '';
      const b = el(`<div class="bubble ${text ? 'txt' : ''} ${say} ${combo ? 'combo' : ''}" style="--bc:${COLORS[seat]}${tint}">
        <span class="be">${esc(e)}</span>${combo ? `<b class="bx">x${n} COMBO!</b>` : ''}</div>`);
      // Near the top edge the bubble hangs below the pawn so it isn't cut off.
      const below = pos.y < (combo ? 170 : 100);
      if (below) b.classList.add('below');
      const item = { el: b, seat, dy: below ? 34 : -26 };
      wrap.appendChild(b);
      this.placeBubble(item, pos);
      this.bubbles.push(item);
      if (combo) this.comboBurst(wrap, pos.x, pos.y + (below ? 60 : -60), e);
      window.setTimeout(() => {
        b.remove();
        this.bubbles = this.bubbles.filter((x) => x !== item);
      }, combo ? 2800 : tone ? 2700 : 2300);
    }
    this.board.emoteHop(seat, combo);
    const mood = tone ? moodForPhrase(e) : moodForEmote(e);
    if (mood) window.setTimeout(() => this.board.react(seat, mood, 1800), 120);
    if (combo) buzz([20, 30, 20, 30, 50]);
    const card = this.root.querySelector<HTMLElement>(`.pcard[data-seat="${seat}"]`);
    card?.animate(
      combo
        ? [{ transform: 'scale(1)' }, { transform: 'scale(1.2) rotate(-5deg)' }, { transform: 'scale(1.1) rotate(4deg)' }, { transform: 'scale(1)' }]
        : [{ transform: 'scale(1)' }, { transform: 'scale(1.12) rotate(-3deg)' }, { transform: 'scale(1)' }],
      { duration: combo ? 600 : 400 },
    );
  }

  /** Put a bubble over (or under) its pawn, kept inside the board's box sideways. */
  private placeBubble(b: { el: HTMLElement; dy: number }, pos: { x: number; y: number }) {
    const half = b.el.offsetWidth / 2 + 6;
    const w = this.q('.boardwrap').clientWidth;
    b.el.style.left = `${Math.max(half, Math.min(w - half, pos.x))}px`;
    b.el.style.top = `${pos.y + b.dy}px`;
  }

  /** Copies of the emote fly out in a ring for a combo. */
  private comboBurst(wrap: HTMLElement, x: number, y: number, e: string) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const p = el(`<span class="combo-bit">${esc(e)}</span>`);
      p.style.left = `${x}px`;
      p.style.top = `${y}px`;
      wrap.appendChild(p);
      const d = 70 + Math.random() * 50;
      p.animate([
        { transform: 'translate(-50%, -50%) scale(.3)', opacity: 1 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(1) rotate(${(Math.random() - 0.5) * 90}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(calc(-50% + ${Math.cos(a) * d * 1.3}px), calc(-50% + ${Math.sin(a) * d * 1.3 + 40}px)) scale(.6)`, opacity: 0 },
      ], { duration: 900, easing: 'cubic-bezier(.2, .8, .4, 1)' }).onfinish = () => p.remove();
    }
  }

  // ------------------------------------------------------------- stickers

  /** Seats the local sender may throw at: everyone still in the game but themselves. */
  private throwTargets(): number[] {
    const st = this.s.state;
    const me = this.s.sender();
    if (st.winner !== null && this.s.mode === 'local') return [];
    return this.s.seats.map((_, i) => i).filter((i) => i !== me && !st.out[i]);
  }

  private startThrow(sticker: Sticker) {
    const targets = this.throwTargets();
    if (!targets.length) return;
    if (targets.length === 1) { this.throwSticker(sticker, targets[0]); return; }
    // Several opponents: let the player pick whose card to hit.
    sfx.select();
    this.aiming = sticker;
    this.renderPlayers();
    this.q('.players').classList.add('aiming');
    this.q('.boardwrap').querySelector('.aim-pill')?.remove();
    this.q('.boardwrap').appendChild(el(`<button class="aim-pill" data-act="aim-cancel">Tap a player to throw ${sticker} <span>✕</span></button>`));
  }

  private stopAiming() {
    if (!this.aiming) return;
    this.aiming = null;
    this.q('.players').classList.remove('aiming');
    this.root.querySelector('.aim-pill')?.remove();
    this.renderPlayers();
  }

  private throwSticker(sticker: Sticker, to: number) {
    this.s.throwAt(sticker, to);
    this.startCooldown();
    this.emotes++;
    this.emotesSent++;
    track('sticker_thrown', {
      ...this.matchProps(), sticker: sticker === '🍅' ? 'tomato' : 'poop',
      at_bot: this.s.seats[to]?.kind === 'bot', spectator: this.s.watching,
    });
  }

  /** Where on the game screen (px, relative to it) a seat's card or the board's foot is. */
  private anchorOf(seat: number): { x: number; y: number } {
    const base = this.root.getBoundingClientRect();
    const card = seat >= 0 ? this.root.querySelector<HTMLElement>(`.pcard[data-seat="${seat}"]`) : null;
    const r = (card ?? this.q('.boardwrap')).getBoundingClientRect();
    return card
      ? { x: r.left - base.left + r.width / 2, y: r.top - base.top + r.height / 2 }
      : { x: r.left - base.left + r.width / 2, y: r.bottom - base.top - 10 };
  }

  /** Where a seat's pawn is on the game screen (px, relative to it), or null if it is off the board. */
  private pawnAnchor(seat: number): { x: number; y: number; r: number } | null {
    const p = seat >= 0 ? this.board.pawnPoint(seat) : null;
    if (!p) return null;
    const base = this.root.getBoundingClientRect();
    return { x: p.x - base.left, y: p.y - base.top, r: p.r };
  }

  /**
   * A sticker flies twice at once: card to card above the board, and pawn to pawn across
   * it. Each splats where it lands.
   */
  private showThrow(from: number, sticker: Sticker, to: number, name?: string) {
    const target = this.root.querySelector<HTMLElement>(`.pcard[data-seat="${to}"]`);
    if (!target) return;
    const kind = sticker === '🍅' ? 'tomato' : 'poop';
    sfx.toss();
    this.flySticker(this.anchorOf(from), this.anchorOf(to), sticker, 42, from < 0 ? name : undefined, () => {
      this.splat(to, kind, sticker);
      if (from >= 0) window.setTimeout(() => this.board.react(from, 'smirk', 1500), 150);
    });
    // Across the board: from the thrower's pawn, or from the near edge for a watcher or a
    // player already knocked out.
    const b = this.pawnAnchor(to);
    if (!b) return;
    let a = this.pawnAnchor(from);
    if (!a) {
      const base = this.root.getBoundingClientRect();
      const r = this.q('.boardwrap').getBoundingClientRect();
      a = { x: r.left - base.left + r.width / 2, y: r.bottom - base.top - 10, r: b.r };
    }
    const size = Math.max(26, Math.min(48, b.r * 1.3));
    this.flySticker(a, b, sticker, size, undefined, () => {
      // The pawn may have moved while the sticker was in the air: splat where it is now.
      this.board.splatPawn(to, kind);
      const now = this.pawnAnchor(to) ?? b;
      const squish = el(`<div class="pawn-splat ${kind}" aria-hidden="true">${sticker}</div>`);
      squish.style.left = `${now.x}px`;
      squish.style.top = `${now.y - now.r * 0.5}px`;
      squish.style.fontSize = `${size}px`;
      this.root.appendChild(squish);
      window.setTimeout(() => squish.remove(), 1200);
    });
  }

  /** One sticker arcing from a to b, spinning, with `done` when it lands. */
  private flySticker(a: { x: number; y: number }, b: { x: number; y: number }, sticker: string,
    size: number, title: string | undefined, done: () => void) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fly = el(`<div class="sticker-fly">${sticker}</div>`);
    fly.style.fontSize = `${size}px`;
    if (title) fly.title = title;
    this.root.appendChild(fly);
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const peak = Math.min(a.y, b.y) - Math.min(90, 40 + dist * 0.2) - Math.abs(a.x - b.x) * 0.15;
    const frames: Keyframe[] = [];
    const steps = 14;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      // Quadratic Bezier through the peak.
      const y = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * peak + t * t * b.y;
      frames.push({ transform: `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${t * 540}deg) scale(${1 + Math.sin(t * Math.PI) * 0.5})` });
    }
    const anim = fly.animate(frames, { duration: reduced ? 1 : 620, easing: 'linear', fill: 'forwards' });
    anim.onfinish = () => { fly.remove(); done(); };
  }

  private splat(to: number, kind: 'tomato' | 'poop', sticker: string) {
    sfx.splat(kind);
    buzz(to === this.s.viewSeat ? [50, 30, 80] : 25);
    this.board.react(to, kind === 'poop' ? 'sad' : 'angry', 2000);
    const card = this.root.querySelector<HTMLElement>(`.pcard[data-seat="${to}"]`);
    if (!card) return;
    const base = this.root.getBoundingClientRect();
    const r = card.getBoundingClientRect();
    const col = kind === 'tomato' ? '#e8333a' : '#7a4a22';
    const hi = kind === 'tomato' ? '#ff7a6b' : '#a8703f';
    const blobs = Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
      const d = 22 + Math.random() * 14;
      return `<circle cx="${50 + Math.cos(a) * d}" cy="${50 + Math.sin(a) * d * 0.7}" r="${5 + Math.random() * 7}" fill="${col}"/>`;
    }).join('');
    const drips = [34, 52, 66].map((x, i) =>
      `<rect class="drip" style="animation-delay:${0.25 + i * 0.15}s" x="${x}" y="52" width="6" height="${16 + i * 6}" rx="3" fill="${col}"/>`).join('');
    const node = el(`<div class="splat ${kind}" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <ellipse cx="50" cy="50" rx="30" ry="22" fill="${col}"/>${blobs}${drips}
        <ellipse cx="42" cy="44" rx="10" ry="6" fill="${hi}" opacity=".8"/>
      </svg><span class="se">${sticker}</span></div>`);
    node.style.left = `${r.left - base.left}px`;
    node.style.top = `${r.top - base.top}px`;
    node.style.width = `${r.width}px`;
    node.style.height = `${r.height}px`;
    this.root.appendChild(node);
    window.setTimeout(() => node.remove(), 2700);
    card.animate([
      { transform: 'scale(1)' }, { transform: 'scale(.88, 1.1) rotate(-4deg)' },
      { transform: 'scale(1.06, .94) rotate(3deg)' }, { transform: 'scale(1)' },
    ], { duration: 450, easing: 'cubic-bezier(.2, 1.6, .4, 1)' });
  }

  // ---------------------------------------------------------------- taunts

  /** After a wall that sends an opponent the long way round, offer a one-tap taunt. */
  private offerTaunt(by: number, before: GameState) {
    const st = this.s.state;
    if (st.winner !== null || this.s.seats[by]?.kind !== 'local') return;
    const hits = wallImpact(before, st, by);
    const added = biggestDetour(hits);
    if (added < TAUNT_MIN_STEPS) return;
    const victim = hits[0].seat;
    const taunt = randomTaunt();
    this.hideTauntChip();
    const who = victim === this.s.viewSeat ? 'you' : this.s.seats[victim]?.name ?? COLOR_NAMES[victim];
    const chip = el(`<div class="taunt-chip" style="--tc:${COLORS[by]}">
        <small>+${added} steps for ${esc(who)}!</small>
        <button class="btn small" data-act="taunt">${esc(taunt)}</button>
        <i class="tc-bar"></i>
      </div>`);
    chip.dataset.taunt = taunt;
    chip.dataset.seat = String(by);
    // Desktop: under the Move/Wall buttons. Phones: at the foot of the board.
    const side = DESKTOP.matches;
    if (side) chip.classList.add('side');
    if (side) this.q('.controls').insertBefore(chip, this.docked);
    else this.q('.boardwrap').appendChild(chip);
    this.tauntChip = chip;
    window.setTimeout(() => { if (this.tauntChip === chip) this.hideTauntChip(); }, 5000);
    track('taunt_offered', { ...this.matchProps(), steps: added });
  }

  private sendTaunt() {
    const chip = this.tauntChip;
    if (!chip) return;
    const seat = Number(chip.dataset.seat);
    this.sendEmote(chip.dataset.taunt as Emote, 'taunt', this.s.mode === 'local' ? seat : undefined);
    this.hideTauntChip();
  }

  private hideTauntChip() {
    const c = this.tauntChip;
    if (!c) return;
    this.tauntChip = null;
    c.classList.add('bye');
    window.setTimeout(() => c.remove(), 200);
  }

  /** A watcher's emote floats up from the bottom of the board with their name on it. */
  private showWatcherEmote(e: string, name: string) {
    sfx.emote();
    const wrap = this.q('.boardwrap');
    const b = el(`<div class="bubble watcher ${toneOf(e) ? 'say' : ''}"><span class="we">${esc(e)}</span><small>${esc(name)}</small></div>`);
    b.style.left = `${18 + Math.random() * 64}%`;
    wrap.appendChild(b);
    window.setTimeout(() => b.remove(), 2600);
    if (!this.q('.watchers').hidden) this.bumpWatchers();
  }

  private banner(text: string, sub: string, seat: number) {
    const wrap = this.q('.boardwrap');
    wrap.querySelectorAll('.banner').forEach((b) => b.remove());
    const b = el(`<div class="banner" style="--bc:${COLORS[seat]}">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`);
    wrap.appendChild(b);
    window.setTimeout(() => b.remove(), 1600);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    // Emote bubbles ride along above their pawn.
    for (const b of this.bubbles) {
      const p = this.board.pawnScreenPos(b.seat);
      if (p) this.placeBubble(b, p);
    }
    const ud = this.s.undo?.deadline;
    if (this.undoCard && ud) {
      const bar = this.undoCard.querySelector<HTMLElement>('.ua-bar i');
      if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, (ud - Date.now()) / UNDO_REPLY_MS))})`;
    }
    const dl = this.s.turnDeadline;
    const st = this.s.state;
    const card = this.root.querySelector<HTMLElement>(`.pcard[data-seat="${st.turn}"]`);
    if (!dl || !card || st.winner !== null) return;
    const left = Math.max(0, dl - Date.now());
    const frac = left / 30_000;
    const fg = card.querySelector<SVGCircleElement>('.timer .fg');
    const txt = card.querySelector<SVGTextElement>('.timer text');
    if (fg) fg.setAttribute('stroke-dashoffset', String(62.83 * (1 - frac)));
    const secs = Math.ceil(left / 1000);
    if (txt) txt.textContent = String(secs);
    const urgent = secs <= 5;
    card.classList.toggle('urgent', urgent);
    if (urgent && secs !== this.lastTick && this.s.canAct(st.turn) && secs > 0) {
      this.lastTick = secs;
      sfx.tickUrgent();
      buzz(10);
    }
  };

  /** XP for the game this device just finished, or null when it doesn't count. */
  private async awardXp() {
    const s = this.s, st = s.state;
    if (s.watching || this.resigned || st.winner === null) return null;
    const humansHere = s.seats.filter((x) => x.kind === 'local').length;
    if (humansHere === 0) return null;
    const bots = s.seats.filter((x) => x.kind === 'bot');
    const rank = { easy: 0, medium: 1, hard: 2, champion: 3 } as const;
    const hardest = bots.map((b) => b.level ?? 'medium').sort((a, b) => rank[b] - rank[a])[0];
    const me = s.viewSeat;
    const mode = s.mode === 'online' ? 'online' : me !== null && bots.length ? 'bot' : 'hotseat';
    // Capture the stable round, mode and outcome before waiting for the local progress lock.
    // Existing XP behavior is preserved for legacy or knocked-out games, but those
    // without a stable eligible result cannot contribute to Daily Journey.
    const props = this.matchProps();
    const roundId = me !== null && st.out[me] ? null : s.roundId;
    const res = await awardGame({
      mode, won: me !== null && won(st, me), players: st.n, botLevel: hardest, rounds: Math.ceil(st.ply / st.n),
    }, roundId);
    if (res.gained) {
      track('xp_gained', { ...props, xp: res.gained, level: res.levelAfter, leveled_up: res.levelAfter > res.levelBefore });
    }
    for (const u of res.unlocked) track('cosmetic_unlocked', { kind: u.kind, item: u.id, level: u.level, from: u.journeyDays ? 'journey' : 'xp' });
    return res;
  }

  private showResults() {
    const counted = this.matchAnalytics.active;
    this.endMatch('finished');
    const xp = counted ? this.awardXp().catch(() => null) : Promise.resolve(null);
    const st = this.s.state;
    const w = st.winner!;
    const me = this.s.viewSeat;
    const iWon = me !== null && won(st, me);
    const hotseat = me === null;
    const watching = this.s.watching;
    window.setTimeout(() => {
      if (this.destroyed) return;
      this.board.celebrate(w);
      if (iWon || hotseat || this.s.seats[w]?.kind === 'local') sfx.win(); else sfx.lose();
      buzz(iWon ? [60, 40, 60, 40, 120] : 80);
    }, 200);
    const f = st.formation;
    const dance = esc(this.s.seats[w]?.cos?.dance ?? 'classic');
    const names = (side: string) => this.s.seats.filter((_, i) => f && team(f, i) === side).map(s => s.name).join(' & ');
    const title = f ? `Team ${team(f, w)} wins!` : iWon ? 'YOU WIN!' : hotseat ? `${this.s.seats[w].name} wins!` : `${this.s.seats[w].name} wins!`;
    const sub = f ? `${names(team(f, w))} vs ${names(team(f, w) === 'A' ? 'B' : 'A')}` : iWon ? 'What a legend! 🏆' : hotseat ? '🏆 Champion of the board' : me !== null && st.out[me] ? 'You were knocked out' : 'So close! Try again?';
    const actions = watching
      ? `<p class="muted">Stay to watch if the players start a rematch.</p>
            <button class="btn ghost" data-act="exit">Back to menu</button>`
      : `<button class="btn green" data-act="rematch"><span class="rm">Rematch</span></button>
            <button class="btn ghost" data-act="exit">Back to menu</button>`;
    this.overlay = el(`
      <div class="overlay">
        <div class="card">
          ${f ? `<div class="battle-result">${this.s.seats.map((_, i) => won(st, i) ? this.avatar(i, 'big') : '').join('')}</div>` : `<victory-preview class="dance-wrap victory-stage dance-${dance}" data-dance="${dance}" hidden>${this.avatar(w, 'big')}</victory-preview>`}
          <p class="result-title" style="color:${f ? '#4b2fb8' : COLORS[w]}">${esc(title)}</p>
          <p class="result-sub">${esc(sub)} · ${Math.ceil(st.ply / st.n)} rounds</p>
          <div class="xp-slot"></div>
          <div class="stack">
            ${this.s.recording ? '<button class="btn blue" data-act="replay">Watch replay</button>' : ''}
            ${actions}
          </div>
        </div>
      </div>`);
    const recording = this.s.recording;
    if (recording?.code) {
      const controls = el('<div class="result-sharing"></div>');
      const copy = el<HTMLButtonElement>('<button class="btn small blue">Share</button>');
      copy.onclick = () => void share(recording);
      controls.append(copy);
      const publish = publicationButton(recording);
      if (publish) controls.append(publish);
      this.overlay.querySelector('[data-act=replay]')?.after(controls);
    }
    this.overlay.style.opacity = '0';
    const overlay = this.overlay;
    window.setTimeout(() => {
      if (this.overlay !== overlay) return;
      overlay.style.opacity = '1';
      overlay.querySelector('victory-preview')?.removeAttribute('hidden');
      void xp.then(res => {
        if (!this.destroyed && this.overlay === overlay && res?.gained) playXp(overlay.querySelector<HTMLElement>('.xp-slot')!, res);
      });
    }, 1500);
    this.root.appendChild(this.overlay);
    this.updateResults();
  }

  private updateResults() {
    if (!this.overlay || this.s.mode !== 'online' || this.s.watching) return;
    const votes = this.s.rematchVotes();
    const humans = this.s.seats.filter((s) => s.kind !== 'bot' && s.connected).length;
    const btn = this.overlay.querySelector<HTMLButtonElement>('[data-act=rematch]')!;
    const mine = this.s.viewSeat !== null && votes.includes(this.s.viewSeat);
    btn.querySelector('.rm')!.textContent = mine ? `Waiting… ${votes.length}/${humans}` : votes.length ? `Rematch (${votes.length}/${humans} ready)` : 'Rematch';
    btn.disabled = mine;
    if (this.s.state.formation && humans !== 4) { btn.disabled = true; btn.querySelector('.rm')!.textContent = 'Waiting for 4 players'; }
  }

  private closeOverlay() {
    this.overlay?.remove();
    this.overlay = null;
  }

  private confirmLeave() {
    sfx.click();
    const st = this.s.state;
    const me = this.s.viewSeat;
    const out = me !== null && st.out[me];
    // Nothing to lose for watchers and players already out.
    if (st.winner !== null || this.s.watching || out) { this.opts.onExit(); return; }
    // In a 4-player online game you can give up and still watch how it ends.
    const canWatch = this.s.mode === 'online' && st.out.filter((o) => !o).length >= 3;
    this.closeOverlay();
    this.overlay = el(`
      <div class="overlay">
        <div class="card">
          <h2>Leave the game?</h2>
          <p class="muted">${this.s.mode === 'online' ? 'You will forfeit this match.' : 'This game will be lost.'}</p>
          <div class="row">
            <button class="btn ghost" data-act="stay">Stay</button>
            <button class="btn red" data-act="leave">Leave</button>
          </div>
          ${canWatch ? '<button class="btn blue" data-act="resign" style="margin-top:10px">🏳️ Give up &amp; watch</button>' : ''}
        </div>
      </div>`);
    this.root.appendChild(this.overlay);
  }
}

function preference(key: string) {
  try { return localStorage.getItem(key) !== 'false'; }
  catch { return true; }
}
