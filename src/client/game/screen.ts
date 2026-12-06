// The in-game screen: player cards, board, controls, emotes, banners and the
// results overlay. Works the same for local and online sessions.

import { COLOR_NAMES, COLORS, EMOTES, type Emote, FATAL_ROOM_ERRORS, RECONNECT_MS } from '../../shared/protocol';
import { unlockedEmotes } from '../../shared/cosmetics';
import { awardGame, level } from '../progress';
import { playXp } from '../wardrobe';
import { pawnSvg } from './looks';
import { type Action, distances, wallsPerPlayer } from '../../shared/rules';
import { UNDO_REPLY_MS, undoRefusalText } from '../../shared/undo';
import { track } from '../analytics';
import { buzz, setMood, sfx, startMusic } from '../audio';
import type { Session, SessionEvent, UndoPending } from '../session';
import { el, esc, toast } from '../ui';
import { BoardView } from './board';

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
  private off: () => void;
  private raf = 0;
  private lastTick = -1;
  private overlay: HTMLElement | null = null;
  private tray: HTMLElement | null = null;
  private announcedTurn = -1;
  private tense = false;
  private heartbeat: number | null = null;
  private keyHandler = (e: KeyboardEvent) => this.onKey(e);
  // Analytics bookkeeping for the current match.
  private matchStart = 0;
  private matchActive = false;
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
          <button class="iconbtn" data-act="menu" aria-label="Leave game">✕</button>
          <div class="roomcode"><span class="rc-title">${esc(opts.title)}</span><span class="watchers" role="status" hidden>👀 <b>0</b><span class="wl"> watching</span></span></div>
          <button class="iconbtn" data-act="emote" aria-label="Emotes">😀</button>
        </div>
        <div class="players ${n === 4 ? 'p4' : ''}"></div>
        <div class="boardwrap"><div class="vignette"></div></div>
        <div class="controls">
          <div class="actions">
            <button class="btn small white undo" data-act="undo" aria-label="Undo your last move" hidden>↩️<span class="lbl"> Undo</span><span class="ucount"></span></button>
            <div class="seg" role="group" aria-label="Action">
              <button data-act="move" class="on">🚶 Move</button>
              <button data-act="wall" class="wall">🧱 Wall <span class="wallcount"></span></button>
            </div>
            <button class="btn small white" data-act="rotate" aria-label="Rotate wall" hidden>↻<span class="lbl"> Rotate</span></button>
            <button class="btn small green" data-act="place" aria-label="Place wall" hidden>✓<span class="lbl"> Place</span></button>
          </div>
          <div class="hint"></div>
        </div>
        <div class="offline-pill">Reconnecting…</div>
      </div>`);
    const wrap = this.root.querySelector<HTMLElement>('.boardwrap')!;
    this.board = new BoardView(wrap, {
      onAction: (a) => this.act(a),
      onInvalid: () => { sfx.invalid(); buzz([20, 40, 20]); },
    });
    this.board.onDanger = (seat, steps) => this.onDanger(seat, steps);
    this.board.onPendingChange = (w) => {
      this.q('[data-act=place]').hidden = !w;
      this.updateHint();
    };

    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!b) return;
      this.onButton(b.dataset.act!);
    });
    window.addEventListener('keydown', this.keyHandler);
    this.off = this.s.on((e) => { this.queue = this.queue.then(() => this.onEvent(e)); });

    this.board.setViewSeat(this.s.viewSeat, n);
    this.board.setLooks(this.looks());
    void this.board.sync(this.s.state).then(() => this.afterChange(true));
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
    this.endMatch('abandoned');
    this.off();
    cancelAnimationFrame(this.raf);
    if (this.heartbeat !== null) clearInterval(this.heartbeat);
    window.removeEventListener('keydown', this.keyHandler);
    this.board.destroy();
    this.root.remove();
  }

  /** Online sessions report connectivity here. */
  setOnline(online: boolean) {
    this.q('.offline-pill').classList.toggle('on', !online);
    if (!online && this.offlineSince === null) {
      this.offlineSince = Date.now();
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
    };
  }

  private beginMatch() {
    this.announcedOut = false;
    this.resigned = false;
    // Watchers didn't play: main.ts tracks spectate_started / spectate_ended for them.
    if (this.s.watching) return;
    this.matchStart = Date.now();
    this.matchActive = this.s.state.winner === null;
    this.emotes = 0;
    this.undosAccepted = 0;
    this.myTimeouts = 0;
    this.tookOver = false;
    if (this.matchActive) track('match_started', { ...this.matchProps(), rejoined: this.s.state.ply > 0 });
  }

  private endMatch(how: 'finished' | 'abandoned') {
    if (!this.matchActive) return;
    this.matchActive = false;
    const st = this.s.state;
    const me = this.s.viewSeat;
    const w = st.winner;
    const result = how === 'abandoned' ? 'abandoned' : me === null ? 'n/a' : w === me ? 'win' : 'loss';
    const winner = w === null ? undefined : this.s.seats[w];
    track(how === 'finished' ? 'match_ended' : 'match_abandoned', {
      ...this.matchProps(),
      result,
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

  private act(a: Action) {
    sfx.select();
    this.board.setActiveSeat(null); // lock input until the move resolves
    this.s.act(a);
    if (this.s.mode === 'local') return;
    // If the server rejects the move, the error event re-enables input.
  }

  private async onEvent(e: SessionEvent) {
    switch (e.k) {
      case 'played': {
        if (e.auto) {
          this.banner(`${this.nameOf(e.seat)} ran out of time!`, 'Auto move', e.seat);
          sfx.timeout();
          if (e.seat === this.s.viewSeat) {
            this.myTimeouts++;
            track('turn_timed_out', { ...this.matchProps(), count: this.myTimeouts });
          }
        }
        await this.board.play(e.seat, e.a, this.s.state);
        this.afterChange(false);
        break;
      }
      case 'sync':
        // A sync to a fresh board is a rematch: close the old match, open a new one.
        if (this.s.state.ply === 0 && this.s.state.winner === null && !this.matchActive) this.beginMatch();
        this.closeOverlay();
        this.board.setViewSeat(this.s.viewSeat, this.s.state.n);
        this.board.setLooks(this.looks());
        await this.board.sync(this.s.state);
        this.afterChange(true);
        break;
      case 'emote':
        if (e.seat < 0) this.showWatcherEmote(e.e, e.name ?? 'Someone');
        else this.showEmote(e.seat, e.e);
        break;
      case 'error':
        if (['illegal_move', 'illegal_wall', 'no_walls_left', 'stale', 'not_your_turn'].includes(e.code)) {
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
    const st = this.s.state;
    this.renderPlayers();
    if (st.winner !== null) {
      this.board.setActiveSeat(null);
      this.updateControls();
      this.sawResult = true;
      if (!this.overlay) this.showResults();
      return;
    }
    this.checkKnockedOut();
    const canAct = this.s.canAct(st.turn);
    this.board.setActiveSeat(canAct ? st.turn : null);
    // On touch screens every turn starts in Move, so a stray tap can't drop a wall.
    const newTurn = this.announcedTurn !== st.ply;
    const resetToMove = newTurn && this.board.wallMode && matchMedia('(pointer: coarse)').matches;
    if (resetToMove || (st.wallsLeft[st.turn] <= 0 && this.board.wallMode)) this.setWallMode(false);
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

  private avatar(seat: number, cls = '') {
    const hat = this.s.seats[seat]?.cos?.hat;
    if (!hat || hat === 'classic') return `<div class="avatar c${seat} ${cls}"></div>`;
    return `<div class="avatar-hat ${cls}">${pawnSvg(COLORS[seat], hat, { tight: true })}</div>`;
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
      if (i === this.s.viewSeat) tags.push('<span class="tag host">YOU</span>');
      if (seat.kind === 'bot') tags.push(`<span class="tag bot">BOT${seat.level ? ' · ' + seat.level : ''}</span>`);
      if (seat.takeover) tags.push('<span class="tag bot">BOT TAKEOVER</span>');
      else if (!seat.connected) tags.push('<span class="tag off">OFFLINE</span>');
      if (seat.timeouts > 0) tags.push(`<span class="tag off">⏰ ${seat.timeouts}/3</span>`);
      const pips = Array.from({ length: max }, (_, k) => `<i class="${k < st.wallsLeft[i] ? '' : 'used'}"></i>`).join('');
      const hot = d[i] >= 0 && d[i] <= 2;
      return `
        <div class="pcard ${st.turn === i && st.winner === null ? 'turn' : ''} ${st.out[i] ? 'out' : ''} ${hot ? 'hot' : ''}"
             data-seat="${i}" style="--c:${COLORS[i]}">
          ${this.avatar(i)}
          <div class="info">
            <div class="pname">${esc(seat.name)}</div>
            <div class="meta"><span class="pips" title="${st.wallsLeft[i]} walls left">${pips}</span>
              <span class="steps">${st.out[i] ? 'OUT' : `🏁 ${d[i]}`}</span>${tags.join('')}</div>
          </div>
          <svg class="timer ${this.s.turnDeadline ? 'on' : ''}" viewBox="0 0 26 26">
            <circle class="bgc" cx="13" cy="13" r="10"/><circle class="fg" cx="13" cy="13" r="10"
              stroke-dasharray="62.83" stroke-dashoffset="0"/><text x="13" y="13"></text>
          </svg>
        </div>`;
    }).join('');
  }

  private updateControls() {
    const st = this.s.state;
    const mineNow = st.winner === null && this.s.canAct(st.turn);
    const seg = this.q('.controls .seg');
    seg.style.visibility = mineNow ? 'visible' : 'hidden';
    const left = st.wallsLeft[st.turn] ?? 0;
    this.q('.wallcount').textContent = `×${left}`;
    this.q<HTMLButtonElement>('[data-act=wall]').disabled = left <= 0;
    this.q('[data-act=rotate]').hidden = !(mineNow && this.board.wallMode);
    if (!mineNow) this.q('[data-act=place]').hidden = true;
    this.q('[data-act=emote]').style.visibility = this.s.mode === 'online' ? 'visible' : 'hidden';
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
    this.q('.controls .actions').classList.toggle('waiting', !mineNow && undoSeat !== null);
    this.updateHint();
  }

  private updateHint() {
    const st = this.s.state;
    const hint = this.q('.hint');
    if (st.winner !== null) { hint.textContent = ''; return; }
    const u = this.s.undo;
    if (u) {
      const waiting = u.voters.filter((v) => !u.yes.includes(v)).map((v) => this.nameOf(v));
      hint.textContent = u.seat === this.s.viewSeat
        ? `⏪ Asking to undo… waiting for ${waiting.join(', ')}`
        : `⏪ ${this.nameOf(u.seat)} asked to undo`;
      return;
    }
    if (!this.s.canAct(st.turn)) {
      const who = this.s.seats[st.turn];
      const wait = who?.kind === 'bot' || who?.takeover ? `${who.name} is thinking…` : `Waiting for ${who?.name ?? '…'}…`;
      const me = this.s.viewSeat;
      if (this.s.watching) hint.textContent = `👀 Watching · ${wait}`;
      else if (me !== null && st.out[me]) hint.textContent = `👀 You're out · ${wait}`;
      else hint.textContent = wait;
      return;
    }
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

  private onButton(act: string) {
    switch (act) {
      case 'move': sfx.click(); this.setWallMode(false); break;
      case 'wall': sfx.click(); this.setWallMode(true); break;
      case 'rotate': this.board.rotateWall(); break;
      case 'place': this.board.confirmPending(); break;
      case 'emote': this.toggleTray(); break;
      case 'menu': this.confirmLeave(); break;
      case 'rematch':
        sfx.click();
        this.s.rematch();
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
      case 'leave': sfx.click(); this.opts.onExit(); break;
    }
  }

  private onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === 'r' || k === ' ') { e.preventDefault(); this.board.rotateWall(); }
    if (k === 'w') this.setWallMode(!this.board.wallMode);
    if (k === 'm') this.setWallMode(false);
    if (k === 'escape') { this.board.cancelPending(); this.setWallMode(false); }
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
    if (this.tray) { this.tray.remove(); this.tray = null; return; }
    sfx.click();
    const all: Emote[] = [...EMOTES, ...unlockedEmotes(level())];
    // Plain-text emotes (like GG) get a smaller font so they fit the tile.
    const btn = (e: string) => `<button data-e="${e}"${/^[\x20-\x7e]+$/.test(e) ? ' class="txt"' : ''}>${e}</button>`;
    this.tray = el(`<div class="emote-tray ${all.length > 8 ? 'more' : ''}">${all.map(btn).join('')}</div>`);
    const anchor = this.q('[data-act=emote]');
    this.tray.style.setProperty('--tray-top', `${anchor.offsetTop + anchor.offsetHeight + 8}px`);
    this.tray.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-e]');
      if (!b) return;
      this.s.emote(b.dataset.e as Emote);
      this.emotes++;
      this.emotesSent++;
      const me = this.s.viewSeat;
      track('emote_sent', {
        ...this.matchProps(), emote: b.dataset.e, finished: this.s.state.winner !== null,
        spectator: this.s.watching, knocked_out: me !== null && this.s.state.out[me],
      });
      this.tray?.remove();
      this.tray = null;
    });
    this.root.appendChild(this.tray);
  }

  private showEmote(seat: number, e: string) {
    sfx.emote();
    const wrap = this.q('.boardwrap');
    const pos = this.board.pawnScreenPos(seat);
    if (pos) {
      const b = el(`<div class="bubble">${esc(e)}</div>`);
      b.style.left = `${pos.x}px`;
      b.style.top = `${pos.y - 20}px`;
      wrap.appendChild(b);
      window.setTimeout(() => b.remove(), 2300);
    }
    const card = this.root.querySelector<HTMLElement>(`.pcard[data-seat="${seat}"]`);
    card?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12) rotate(-3deg)' }, { transform: 'scale(1)' }], { duration: 400 });
  }

  /** A watcher's emote floats up from the bottom of the board with their name on it. */
  private showWatcherEmote(e: string, name: string) {
    sfx.emote();
    const wrap = this.q('.boardwrap');
    const b = el(`<div class="bubble watcher"><span class="we">${esc(e)}</span><small>${esc(name)}</small></div>`);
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
  private awardXp() {
    const s = this.s, st = s.state;
    if (s.watching || this.resigned || st.winner === null) return null;
    const humansHere = s.seats.filter((x) => x.kind === 'local').length;
    if (humansHere === 0) return null;
    const bots = s.seats.filter((x) => x.kind === 'bot');
    const rank = { easy: 0, medium: 1, hard: 2 } as const;
    const hardest = bots.map((b) => b.level ?? 'medium').sort((a, b) => rank[b] - rank[a])[0];
    const me = s.viewSeat;
    const mode = s.mode === 'online' ? 'online' : me !== null && bots.length ? 'bot' : 'hotseat';
    const res = awardGame({
      mode, won: me !== null && st.winner === me, players: st.n, botLevel: hardest, rounds: Math.ceil(st.ply / st.n),
    });
    if (res.gained) {
      track('xp_gained', { ...this.matchProps(), xp: res.gained, level: res.levelAfter, leveled_up: res.levelAfter > res.levelBefore });
    }
    for (const u of res.unlocked) track('cosmetic_unlocked', { kind: u.kind, item: u.id, level: u.level });
    return res;
  }

  private showResults() {
    const counted = this.matchActive;
    this.endMatch('finished');
    const xp = counted ? this.awardXp() : null;
    const st = this.s.state;
    const w = st.winner!;
    const me = this.s.viewSeat;
    const iWon = me !== null && w === me;
    const hotseat = me === null;
    const watching = this.s.watching;
    window.setTimeout(() => {
      this.board.celebrate(w);
      if (iWon || hotseat || this.s.seats[w]?.kind === 'local') sfx.win(); else sfx.lose();
      buzz(iWon ? [60, 40, 60, 40, 120] : 80);
    }, 200);
    const title = iWon ? 'YOU WIN!' : hotseat ? `${this.s.seats[w].name} wins!` : `${this.s.seats[w].name} wins!`;
    const sub = iWon ? 'What a legend! 🏆' : hotseat ? '🏆 Champion of the board' : me !== null && st.out[me] ? 'You were knocked out' : 'So close! Try again?';
    const actions = watching
      ? `<p class="muted">Stay to watch if the players start a rematch.</p>
            <button class="btn ghost" data-act="exit">Back to menu</button>`
      : `<button class="btn green" data-act="rematch"><span class="emoji">🔁</span> <span class="rm">Rematch</span></button>
            <button class="btn ghost" data-act="exit">Back to menu</button>`;
    this.overlay = el(`
      <div class="overlay">
        <div class="card">
          ${this.avatar(w, 'big')}
          <p class="result-title" style="color:${COLORS[w]}">${esc(title)}</p>
          <p class="result-sub">${esc(sub)} · ${Math.ceil(st.ply / st.n)} rounds</p>
          <div class="xp-slot"></div>
          <div class="stack">
            ${actions}
          </div>
        </div>
      </div>`);
    this.overlay.style.opacity = '0';
    const overlay = this.overlay;
    window.setTimeout(() => {
      if (this.overlay !== overlay) return;
      overlay.style.opacity = '1';
      if (xp?.gained) playXp(overlay.querySelector<HTMLElement>('.xp-slot')!, xp);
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
