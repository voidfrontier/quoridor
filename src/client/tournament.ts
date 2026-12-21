import './tournament.css';
import { formats, modes, seeds, starters, rank, type Cup, type Duel } from '../shared/tournament';
import { guest } from './guest';
import { el, esc, toast } from './ui';
type Nav = {
  show: (n: HTMLElement, leave: () => void) => void;
  home: () => void;
  room: (code: string, watch: boolean) => void;
};
type Entry = { cup: Cup; host: boolean; me: number };
type Saved = Pick<Cup, 'id' | 'title' | 'phase'> & { host: boolean };
const url = '/api/cups';
const store = 'qp.tournaments';
const saved = (): Saved[] => JSON.parse(localStorage.getItem(store) || '[]');
const active = new Map<string, { socket?: WebSocket; key?: string; host: boolean; cup: Cup }>();
let playing = '',
  render: ((c: Cup) => void) | undefined;
export const occupied = () =>
  [...active.values()].some(
    (s) => s.cup.phase === 'Live' && s.key && s.cup.players.some((p) => p.key === s.key),
  );
export function release() {
  playing = '';
}
async function post(id: string, action: string, extra = {}) {
  const r = await fetch(url + (id ? '/' + id : ''), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pid: guest().id, name: guest().name, action, ...extra }),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || 'Unavailable');
  return data;
}
function remember(c: Cup, host: boolean, joined: boolean) {
  const previous = saved();
  const entry = previous.find((x) => x.id === c.id);
  if ((!entry && !joined && !host) || (entry && entry.phase === c.phase && (joined || host))) return;
  const list = previous.filter((x) => x.id !== c.id);
  if (joined || host) list.unshift({ id: c.id, title: c.title, phase: c.phase, host });
  localStorage.setItem(store, JSON.stringify(list));
}
function listen(e: Entry, nav: Nav) {
  const id = e.cup.id;
  active.get(id)?.socket?.close();
  const state = {
    cup: e.cup,
    key: e.cup.players[e.me]?.key,
    host: e.host,
    socket: undefined as WebSocket | undefined,
  };
  active.set(id, state);
  const update = (c: Cup) => {
    if (active.get(id) !== state) return;
    state.cup = c;
    const me = c.players.findIndex((p) => p.key === state.key);
    remember(c, e.host, me >= 0);
    render?.(c);
    const game = c.games.find((g) => g.room && !g.blocked && [g.a, g.b].includes(me));
    if (game?.room && game.room !== playing && (!playing || sessionStorage.getItem('qp.playCup') === id)) {
      playing = game.room;
      nav.room(playing, false);
    } else if (playing && !game && sessionStorage.getItem('qp.playCup') === id) {
      playing = '';
      sessionStorage.removeItem('qp.playCup');
      hub(nav, id);
    }
    if (game?.room && game.room === playing) sessionStorage.setItem('qp.playCup', id);
    if (c.phase === 'Finished' || c.phase === 'Cancelled') {
      state.socket?.close();
    }
  };
  const connect = () => {
    if (['Finished', 'Cancelled'].includes(state.cup.phase)) return;
    if (active.get(id) !== state) return;
    const ws = (state.socket = new WebSocket(location.origin.replace(/^http/, 'ws') + url + '/' + id));
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.game) {
        const c = state.cup;
        c.games[msg.index] = msg.game;
        c.players[msg.game.a] = msg.a;
        c.players[msg.game.b] = msg.b;
        update(c);
      } else update(msg);
    };
    ws.onclose = () => {
      if (state.socket === ws && active.get(id) === state) setTimeout(connect, 10000);
    };
  };
  update(e.cup);
  connect();
}
export function restore(nav: Nav) {
  for (const s of saved().filter((x) => ['Live', 'Open'].includes(x.phase)))
    void post(s.id, 'view')
      .then((e) => listen(e, nav))
      .catch(() => {});
}
const button = (key: string, text: string, cls = '') =>
  `<button type="button" data-key="${key}" class="btn ${cls}">${text}</button>`;
const select = (name: string, label: string, list: readonly string[]) =>
  `<label>${label}<select name="${name}">${list.map((v, i) => `<option value="${i}">${v}</option>`).join('')}</select></label>`;
export function hub(nav: Nav, initial = '') {
  const locationUrl = new URL(location.href);
  locationUrl.searchParams.delete('room');
  locationUrl.searchParams.delete('watch');
  window.history.replaceState(window.history.state, '', locationUrl);
  const root = el('<div class="screen cup"><section class="card"></section></div>');
  const box = root.querySelector('section')!;
  const rounds = new Map<number, Duel[]>();
  let current = '',
    grid = innerWidth > 650,
    zoom = 1,
    tab = 'Open',
    history: Duel[] | undefined,
    round = 0,
    alive = true,
    version = 0;
  const link = (id: string, ticket = '') =>
    location.origin + location.pathname + '?cup=' + id + (ticket ? '&ticket=' + ticket : '');
  const close = () => {
    const s = active.get(current);
    if (s && ((!s.key && !s.host) || ['Finished', 'Cancelled'].includes(s.cup.phase))) {
      active.delete(current);
      s.socket?.close();
    }
  };
  nav.show(root, () => {
    alive = false;
    render = undefined;
    close();
  });
  const header = (back: string, title: string) =>
    `<header>${button(back, '‹', 'ghost')}<h2>${esc(title)}</h2></header>`;
  const handle = (err: Error) => toast(err.message);
  const list = async (t: string) => {
    const v = ++version;
    close();
    current = '';
    tab = t;
    box.innerHTML =
      header('home', '🏆 Tournament Hub') +
      `<nav>${['Open', 'Live', 'Participating', 'Hosting', 'History'].map((k) => button(k, k === 'Open' ? 'Registration open' : k, t === k ? 'blue' : 'ghost')).join('')}</nav>
 <div class="cup-list">Loading…</div>
 <footer>${button('create', '＋ Create tournament', 'green')}${button('code', 'Join by code', 'ghost')}</footer>`;
    const rows: Saved[] =
      t === 'Open' || t === 'Live'
        ? await fetch(url + '?phase=' + t).then((r) => r.json())
        : saved().filter((x) =>
            t === 'History'
              ? ['Finished', 'Cancelled'].includes(x.phase)
              : !['Finished', 'Cancelled'].includes(x.phase) && (t === 'Hosting' ? x.host : !x.host),
          );
    if (v !== version) return;
    box.querySelector('.cup-list')!.innerHTML =
      rows
        .map((x: Saved & { format?: number; start?: number }) =>
          button(
            'go:' + x.id,
            `${esc(x.title)} <small>${x.format === undefined ? x.phase : formats[x.format]} ${x.start ? new Date(x.start).toLocaleString() : ''} ›</small>`,
            'ghost',
          ),
        )
        .join('') || '<p class="muted">No tournaments here yet.</p>';
  };
  const draw = (c: Cup) => {
    if (!alive || current !== c.id) return;
    if (!history) round = 0;
    const s = active.get(current)!;
    const me = c.players.findIndex((p) => p.key === s.key),
      host = s.host,
      open = c.phase === 'Open';
    const player = (id: number) => esc(c.players[id].name) + (id === me ? ' ★' : '');
    const games = history ?? c.games;
    const card = (g: Duel, i: number) => {
      const mine = [g.a, g.b].includes(me);
      return `<article data-a="${g.a}" data-b="${g.b}" data-winner="${g.winner ?? ''}" class="${mine ? 'mine' : ''}"><small>${esc(g.lane)} · BO${g.target * 2 - 1} · ${g.factor}×</small>
 ${[g.a, g.b].map((id, k) => `<div class="${g.winner === id ? 'won' : ''}">${player(id)} <b>${g.score[k]}${g.winner === id ? ' ✓' : ''}</b></div>`).join('')}
 ${g.blocked ? (host ? button('retry:' + i, 'Restart room') + (!mine ? button('resolve:' + i, 'Resolve absence') : '') : 'Awaiting host') : g.room ? button('watch:' + g.room, mine ? 'Enter room' : '● LIVE · Watch', 'green') : g.walk ? 'Walkover' : g.winner === undefined ? 'Preparing…' : ''}</article>`;
    };
    const tree = grid && [0, 1, 4].includes(c.format);
    const selected = round || c.round;
    const columns = new Map(rounds);
    columns.set(c.round, c.games);
    const view = tree
      ? [...columns]
          .sort(([a], [b]) => a - b)
          .map(
            ([r, duels]) =>
              `<section data-round="${r}"><strong>Round ${r}</strong>${duels.map(card).join('')}</section>`,
          )
          .join('')
      : games.map(card).join('');
    const point = box.querySelector('.matches')?.scrollLeft || 0;
    box.innerHTML =
      header('back', c.title) +
      `<p>${formats[c.format]} · ${modes[c.access]} · ${c.phase} · ${c.players.length} players</p>
 <nav>${button('share', 'Copy link · ' + c.id, 'ghost')}${host && c.access === 3 && open ? button('invite', 'Invite') : ''}</nav>
 ${c.start && open ? '<p>Starts ' + new Date(c.start).toLocaleString() + ' · Check in 15 min before</p>' : ''}
 ${
   open
     ? `<p class="muted">Bonus Elo from 8 players, once per opponent per UTC day. Walkovers are unrated. Wait time ${c.wait}s.</p>
 <nav>${me < 0 ? button('join', c.access === 2 && !host ? 'Request entry' : 'Join', 'green') : button('leave', 'Withdraw', 'ghost') + (!c.players[me].checked ? button('check', 'Check in') : '')}
 ${host ? button('shuffle', 'Shuffle unlocked', 'ghost') + (!c.start ? button('start', 'Start tournament', 'blue') : '') + button('cancel', 'Cancel', 'ghost') : ''}</nav>`
     : ''
 }
 ${c.phase === 'Finished' ? '<h3>' + c.podium.map((id, k) => ['🥇', '🥈', '🥉'][k] + player(id)).join(' · ') + '</h3>' : ''}
 ${
   c.round
     ? `<nav>${button('toggle', grid ? 'Round view' : 'Interactive bracket', 'ghost')}${button('find', 'Find my match', 'ghost')}${grid ? button('minus', '−') + button('plus', '＋') : ''}</nav>
 <nav>${Array.from({ length: c.round }, (_, i) => button('round:' + (i + 1), 'R' + (i + 1), (round || c.round) === i + 1 ? 'blue' : 'ghost')).join('')}</nav>
 <div class="matches ${tree ? 'tree' : grid ? 'grid' : ''}" style="--zoom:${zoom}">${view}</div>`
     : ''
 }
 <h3>${open ? 'Registration' : 'Standings'}</h3>
 ${(open ? c.players.map((_, i) => i) : rank(c))
   .map((i) => {
     const p = c.players[i];
     return `<div class="entry"><strong>${player(i)}</strong> ${open ? p.rating + ' ' + (p.pending ? 'Pending' : p.checked ? '✓' : 'Waiting') : (p.group !== undefined && c.format === 4 ? 'G' + (p.group + 1) + ' · ' : '') + p.wins + 'W ' + (p.losses + (p.groupLosses ?? 0)) + 'L · ' + p.points + ' pts'}
 ${host && open ? button('lock:' + i, p.locked ? 'Unlock' : 'Lock', 'ghost') + (p.pending ? button('approve:' + i, 'Approve', 'green') : '') + (i ? button('up:' + i, '↑', 'ghost') : '') + button('remove:' + i, '×', 'ghost') : ''}</div>`;
   })
   .join('')}`;
    const matches = box.querySelector('.matches');
    if (matches) {
      matches.scrollLeft = point;
      if (tree) {
        const sections = Array.from(matches.querySelectorAll<HTMLElement>('section'));
        const target = sections.find((el) => Number(el.dataset.round) === selected);
        if (target && (!point || round)) matches.scrollLeft = target.offsetLeft;
        const from = new Map<string, HTMLElement>();
        const paths: string[] = [];
        for (const column of sections) {
          for (const node of column.querySelectorAll<HTMLElement>('article')) {
            for (const key of [node.dataset.a!, node.dataset.b!]) {
              const origin = from.get(key);
              if (!origin) continue;
              const x = origin.offsetLeft + origin.offsetWidth,
                y = origin.offsetTop + origin.offsetHeight / 2;
              const end = node.offsetTop + node.offsetHeight / 2;
              paths.push(`M${x} ${y} h18 V${end} H${node.offsetLeft}`);
            }
            if (node.dataset.winner) from.set(node.dataset.winner, node);
          }
        }
        matches.insertAdjacentHTML(
          'afterbegin',
          `<svg aria-hidden="true" width="${matches.scrollWidth}" height="${matches.scrollHeight}"><path d="${paths.join(' ')}" fill="none" stroke="#a699dc" stroke-width="2"/></svg>`,
        );
      }
    }
  };
  let seen = '';
  render = (c) => {
    draw(c);
    const stamp = c.id + ':' + c.round;
    if (c.id === current && grid && seen !== stamp) {
      seen = stamp;
      void loadTree(c).catch(handle);
    }
  };
  const open = async (id: string) => {
    const v = ++version;
    const e: Entry = await post(id, 'view');
    if (!alive || version !== v) return;
    close();
    rounds.clear();
    seen = '';
    current = id;
    round = 0;
    history = undefined;
    listen(e, nav);
  };
  async function loadTree(c: Cup) {
    if (!alive || c.round < 2 || ![0, 1, 4].includes(c.format) || rounds.has(c.round - 1)) return;
    const rows: [number, Duel[]][] = await post(c.id, 'bracket');
    if (current !== c.id || !alive) return;
    for (const [r, duels] of rows) if (duels) rounds.set(r, duels);
    draw(active.get(current)!.cup);
  }
  async function loadRound(i: number) {
    const s = active.get(current);
    round = i;
    if (s && s.cup.round !== i && !rounds.has(i)) {
      const past = await post(current, 'history', { i });
      if (!alive || s !== active.get(current) || i !== round) return;
      rounds.set(i, past);
    }
    history = s && s.cup.round === i ? undefined : rounds.get(i);
    if (s) draw(s.cup);
  }
  const click = async (key: string) => {
    const [act, arg] = key.split(':');
    if (act === 'home') return nav.home();
    if (act === 'back') return list(tab);
    if (act === 'go') return open(arg);
    if (act === 'code') {
      const id = prompt('Tournament code')?.trim().toUpperCase();
      if (id && /^[A-Z0-9]{10}$/.test(id)) return open(id);
      return;
    }
    if (act === 'create') {
      ++version;
      box.innerHTML =
        header('back', 'Create tournament') +
        `<form>
 <label>Title<input required maxlength="42" name="title" placeholder="Friday Open"></label>
 ${select('format', 'Format', formats)}${select('access', 'Access', modes)}${select('seed', 'Seeding', seeds)}${select('starter', 'First move', starters)}
 <label>Wins needed per round · last value repeats<input name="targets" value="1" pattern="[1-9][0-9]?(,[1-9][0-9]?)*" required></label>
 <label>Wait time in seconds<input type="number" min="30" max="3600" name="wait" value="180" required></label>
 <label>Scheduled start · optional<input type="datetime-local" name="start"></label>
 <label><input type="checkbox" name="bronze"> Third place match (single knockout)</label>
 <label><input type="checkbox" name="play" checked> Join as player</label>
 <button class="btn green">Create</button></form>`;
      return;
    }
    if (!current) return list(act);
    const s = active.get(current);
    if (!s) return;
    if (act === 'watch') {
      playing = arg;
      const mine = s.cup.games.some(
        (g) => g.room === arg && [g.a, g.b].some((i) => s.cup.players[i].key === s.key),
      );
      if (!mine) playing = '';
      return nav.room(arg, !mine);
    }
    if (act === 'round') return loadRound(Number(arg));
    if (act === 'find') {
      await loadRound(s.cup.round);
      const mine = box.querySelector(
        grid && [0, 1, 4].includes(s.cup.format) ? '[data-round="' + s.cup.round + '"] .mine' : '.mine',
      );
      if (mine) mine.scrollIntoView({ block: 'center', inline: 'center' });
      else toast('No match in this round');
      return;
    }
    if (act === 'toggle' || act === 'minus' || act === 'plus') {
      if (act === 'toggle') {
        grid = !grid;
        if (grid) await loadTree(s.cup);
      } else zoom = Math.min(1.6, Math.max(0.65, zoom + (act === 'minus' ? -0.1 : 0.1)));
      return draw(s.cup);
    }
    if (act === 'share' || act === 'invite') {
      const ticket = act === 'invite' ? (await post(current, 'invite')).ticket : '';
      const text = link(current, ticket);
      try {
        await navigator.clipboard.writeText(text);
        toast('Link copied');
      } catch {
        prompt('Copy link', text);
      }
      return;
    }
    if (['cancel', 'start', 'remove', 'leave'].includes(act) && !confirm('Confirm ' + act + '?')) return;
    const side = act === 'resolve' ? prompt('Award walkover to player 1 or 2?') : null;
    if (act === 'resolve' && side !== '1' && side !== '2') return;
    const club = act === 'join' && s.cup.seed === 4 ? prompt('Club (optional)') : '';
    const e = await post(current, act, {
      i: Number(arg),
      side: Number(side) - 1,
      club,
      ticket: new URLSearchParams(location.search).get('ticket'),
    });
    if (alive) {
      if (['join', 'leave'].includes(act)) listen(e, nav);
      else if (!s.socket || s.socket.readyState !== WebSocket.OPEN) listen(e, nav);
    }
  };
  root.onclick = (ev) => {
    const k = (ev.target as Element).closest('button')?.dataset.key;
    if (k) void click(k).catch(handle);
  };
  root.onsubmit = (ev) => {
    ev.preventDefault();
    const f = ev.target as HTMLFormElement;
    const b = Object.fromEntries(new FormData(f));
    const submit = f.querySelector('button')!;
    submit.disabled = true;
    void post('', 'create', {
      ...b,
      ...Object.fromEntries(['format', 'access', 'seed', 'starter', 'wait'].map((k) => [k, Number(b[k])])),
      start: b.start ? Date.parse(String(b.start)) : 0,
    })
      .then(async (e: Entry) => {
        if (b.play) e = await post(e.cup.id, 'join');
        current = e.cup.id;
        listen(e, nav);
      })
      .catch(handle)
      .finally(() => (submit.disabled = false));
  };
  void (initial ? open(initial) : list(tab)).catch((err) => {
    handle(err);
    void list(tab);
  });
}
