// End-to-end smoke test against a running `wrangler dev` (default http://localhost:8787).
// Usage: node scripts/e2e-server.mjs [baseUrl]
import WebSocket from 'ws';

const BASE = process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:8787';
const WS = BASE.replace(/^http/, 'ws');
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function client(path, headers = {}) {
  const ws = new WebSocket(WS + path, { headers });
  const msgs = [];
  const waiters = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString());
    msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); }
  });
  const wait = (pred, ms = 8000) => new Promise((res, rej) => {
    const hit = msgs.find(pred);
    if (hit) { msgs.splice(msgs.indexOf(hit), 1); return res(hit); }
    const w = { pred: (m) => { if (pred(m)) { msgs.splice(msgs.indexOf(m), 1); return true; } return false; }, res };
    waiters.push(w);
    setTimeout(() => rej(new Error('timeout waiting')), ms);
  });
  const opened = new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  return { ws, msgs, wait, opened, send: (m) => ws.send(JSON.stringify(m)) };
}

const pid = () => 'test-' + Math.random().toString(36).slice(2, 12);

async function privateRoom2p() {
  const r = await fetch(BASE + '/api/rooms', { method: 'POST', body: JSON.stringify({ size: 2 }) }).then((r) => r.json());
  ok(/^[A-Z2-9]{5}$/.test(r.code), `create room ${r.code}`);
  const info = await fetch(`${BASE}/api/rooms/${r.code}`).then((r) => r.json());
  ok(info.phase === 'lobby' && info.size === 2, 'room info');
  const p1 = pid(), p2 = pid();
  const a = client(`/api/rooms/${r.code}/ws?pid=${p1}&name=Alice&cos=crown.neon.rocket`);
  const wa = await a.wait((m) => m.t === 'welcome');
  a.send({ t: 'ping', keepalive: true });
  ok(!('now' in await a.wait(m => m.t === 'pong')), 'runtime answers room keepalive');
  a.send({ t: 'ping' });
  ok(Number.isFinite((await a.wait(m => m.t === 'pong')).now), 'legacy ping returns server time');
  ok(wa.seat === 0 && wa.room.hostSeat === 0, 'alice seat 0 host');
  ok(wa.room.roundId === undefined, 'lobby has no round identity');
  ok(wa.room.seats[0].cos?.hat === 'crown' && wa.room.seats[0].cos?.wall === 'neon'
    && wa.room.seats[0].cos?.dance === 'rocket', 'alice cosmetics and dance shown to the room');
  const b = client(`/api/rooms/${r.code}/ws?pid=${p2}&name=Bob&cos=hacker.x`);
  const wb = await b.wait((m) => m.t === 'welcome');
  ok(wb.seat === 1, 'bob seat 1');
  ok(wb.room.seats[1].cos?.hat === 'classic', 'unknown cosmetics fall back to classic');
  // Bob cannot start
  b.send({ t: 'start' });
  ok((await b.wait((m) => m.t === 'error')).code === 'forbidden', 'non-host cannot start');
  a.send({ t: 'start' });
  const st = await b.wait((m) => m.t === 'room' && m.room.phase === 'playing');
  ok(st.room.game.turn === 0 && st.room.turnDeadline > Date.now(), 'game started with timer');
  const roundId = st.room.roundId;
  ok(typeof roundId === 'string' && /^[0-9a-f-]{36}$/.test(roundId), 'game receives an opaque round identity');
  // Out-of-turn and illegal moves
  b.send({ t: 'action', a: { type: 'move', x: 4, y: 1 }, ply: 0 });
  ok((await b.wait((m) => m.t === 'error')).code === 'not_your_turn', 'out of turn rejected');
  a.send({ t: 'action', a: { type: 'move', x: 4, y: 6 }, ply: 0 });
  ok((await a.wait((m) => m.t === 'error')).code === 'illegal_move', 'illegal move rejected');
  a.send({ t: 'action', a: { type: 'move', x: 4, y: 7 }, ply: 0 });
  const pl = await b.wait((m) => m.t === 'played');
  ok(pl.seat === 0 && pl.room.game.pawns[0].y === 7, 'legal move broadcast');
  ok(pl.room.roundId === roundId, 'accepted moves preserve round identity');
  b.send({ t: 'action', a: { type: 'wall', x: 3, y: 6, o: 'h' }, ply: 1 });
  const pw = await a.wait((m) => m.t === 'played' && m.seat === 1);
  ok(pw.a.type === 'wall' && pw.room.game.wallsLeft[1] === 9, 'wall placed');
  a.send({ t: 'action', a: { type: 'wall', x: 4, y: 6, o: 'h' }, ply: 2 });
  ok((await a.wait((m) => m.t === 'error')).code === 'illegal_wall', 'overlapping wall rejected');
  // Emote
  a.send({ t: 'emote', e: '🔥' });
  ok((await b.wait((m) => m.t === 'emote')).e === '🔥', 'emote relayed');
  // Taunts: a preset taunt is a valid emote, stickers fly at another seat, never your own
  await sleep(1300);
  a.send({ t: 'emote', e: 'Detour!' });
  ok((await b.wait((m) => m.t === 'emote')).e === 'Detour!', 'preset taunt relayed');
  await sleep(1300);
  a.send({ t: 'throw', s: '🍅', to: 0 });
  a.send({ t: 'throw', s: '🍌', to: 1 });
  await sleep(300);
  ok(!b.msgs.some((m) => m.t === 'throw'), 'self-throw and unknown sticker dropped');
  await sleep(1300);
  a.send({ t: 'throw', s: '🍅', to: 1 });
  const th = await b.wait((m) => m.t === 'throw');
  ok(th.seat === 0 && th.to === 1 && th.s === '🍅', 'sticker throw relayed');
  // Reconnect: Alice drops and comes back to the same seat
  a.ws.close();
  const dc = await b.wait((m) => m.t === 'room' && !m.room.seats[0].connected);
  ok(!!dc, 'disconnect shown');
  const a2 = client(`/api/rooms/${r.code}/ws?pid=${p1}&name=Alice`);
  const wa2 = await a2.wait((m) => m.t === 'welcome');
  ok(wa2.seat === 0 && wa2.room.seats[0].connected && wa2.room.game.ply === 2, 'reconnected to same seat');
  ok(wa2.room.roundId === roundId, 'reconnect preserves round identity');
  // A third player can't take a seat in a running game: they watch instead
  const c = client(`/api/rooms/${r.code}/ws?pid=${pid()}&name=Eve`);
  const wc = await c.wait((m) => m.t === 'welcome');
  ok(wc.seat === -1 && wc.spectator && wc.room.game.ply === 2, 'late joiner watches instead');
  c.ws.close();
  // Bob leaves -> Alice wins by forfeit
  b.send({ t: 'leave' });
  const end = await a2.wait((m) => m.t === 'room' && m.room.phase === 'ended');
  ok(end.room.game.winner === 0, 'forfeit gives win');
  ok(end.room.roundId === roundId, 'terminal result retains round identity');
  const saved = await a2.wait(m => m.t === 'replay');
  ok(saved.replay.version === 2 && saved.replay.info.mode === 'friends'
    && saved.replay.info.seats[0].cos.hat === 'crown', 'replay preserves starting cosmetics and mode');
  ok(saved.proof && !JSON.stringify(saved).includes(p1), 'private replay has proof without guest ID');
  if (['127.0.0.1','localhost'].includes(new URL(BASE).hostname)) {
    const path = BASE + '/api/community/' + saved.code;
    const headers = { Authorization:'Bearer ' + saved.publishKey };
    const body = JSON.stringify({replay:saved.replay,expires:saved.expires,proof:saved.proof});
    ok((await fetch(path,{method:'PUT',headers,body})).ok,'Friends participant publishes');
    ok((await fetch(path,{method:'DELETE',headers})).ok,'Friends participant unpublishes');
  }
  ok(saved.replay.events.map(e => e.t).join() === 'play,play,emote,emote,throw,out',
    'reconnected player receives only accepted events and forfeit');
  a2.ws.close();
  return p1;
}

async function teamBattle() {
  const { code } = await fetch(BASE + '/api/rooms', { method: 'POST', body: JSON.stringify({ size: 4, battle: true }) }).then(r => r.json());
  const players = [];
  for (const name of ['Alpha', 'Beta', 'Gamma', 'Delta']) {
    const p = client(`/api/rooms/${code}/ws?pid=${pid()}&name=${name}`);
    players.push(p);
    await p.wait(m => m.t === 'welcome');
  }
  const [a, b, c, d] = players;
  a.send({ t: 'formation', choice: 'Parallel' });
  await b.wait(m => m.room?.battle === 'Parallel');
  a.send({ t: 'start' });
  const started = await Promise.all(players.map(p => p.wait(m => m.t === 'welcome' && m.room.phase === 'playing')));
  ok(started.map(m => m.seat).join() === '2,3,0,1', 'team seat mapping');
  const roundId = started[0].room.roundId;
  ok(typeof roundId === 'string' && started.every(m => m.room.roundId === roundId), 'team players receive the same round identity');
  c.send({ t: 'mark', target: { type: 'pawn', seat: 1 } });
  await d.wait(m => m.t === 'marks' && m.marks.length === 1);
  const order = [c, d, a, b];
  for (let ply = 0; ply < 29; ply++) {
    const seat = ply % 4, k = Math.floor(ply / 4);
    const x = seat === 0 ? 6 : seat === 3 ? (k % 2 ? 8 : 7) : k % 2 ? 2 : 1;
    const y = seat === 0 ? 7 - k : seat === 1 ? 8 : 0;
    order[seat].send({ t: 'action', ply, a: { type: 'move', x, y } });
    await c.wait(m => m.t === 'played' && m.room.game.ply === ply + 1);
  }
  const end = await a.wait(m => m.t === 'played' && m.room.phase === 'ended');
  ok(end.room.game.winner === 0 && end.room.game.formation === 'Parallel', 'parallel team finishes');
  ok(end.room.roundId === roundId, 'team result retains round identity');
  ok(!a.msgs.some(m => m.t === 'marks' && m.marks.length), 'opponents never receive team targets');
  for (const p of players) p.send({ t: 'rematch' });
  const next = await a.wait(m => m.t === 'room' && m.room.game?.turn === 1 && m.room.game.ply === 0);
  ok(next.room.game.formation === 'Parallel' && next.room.seats[2].name === 'Alpha', 'rematch retains formation and team');
  ok(typeof next.room.roundId === 'string' && next.room.roundId !== roundId, 'rematch gets a new round identity');
  for (const p of players) p.ws.close();
}

async function botGame4p() {
  // Exercise both online four-player modes against the same worker.
  await teamBattle();
  const r = await fetch(BASE + '/api/rooms', { method: 'POST', body: JSON.stringify({ size: 4 }) }).then((r) => r.json());
  const a = client(`/api/rooms/${r.code}/ws?pid=${pid()}&name=Solo`);
  await a.wait((m) => m.t === 'welcome');
  a.send({ t: 'addBot', seat: 1, level: 'hard' });
  const rb = await a.wait((m) => m.t === 'room' && m.room.seats[1].bot);
  ok(rb.room.seats[1].level === 'hard', 'host added hard bot');
  a.send({ t: 'start' });
  const st = await a.wait((m) => m.t === 'room' && m.room.phase === 'playing');
  ok(st.room.seats.every((s) => !s.empty), 'empty seats filled with bots');
  // Human moves, then the 3 bots should each play on their own.
  a.send({ t: 'action', a: { type: 'move', x: 4, y: 7 }, ply: 0 });
  await a.wait((m) => m.t === 'played' && m.seat === 0);
  const seen = new Set();
  for (let i = 0; i < 3; i++) seen.add((await a.wait((m) => m.t === 'played', 6000)).seat);
  ok(seen.size === 3, 'three bots played in turn');
  a.ws.close();
}

async function matchmakingBurst() {
  const join = (size) => client(`/api/match?size=${size}&pid=${pid()}&name=Guest`);
  const quitter = join(4);
  await quitter.wait(m => m.t === 'queued');
  const closed = new Promise(resolve => quitter.ws.once('close', resolve));
  quitter.ws.close();
  await closed;
  const players = [join(4), join(4), join(4), join(4), join(2), join(2)];
  const matches = await Promise.all(players.map(p => p.wait(m => m.t === 'matched')));
  ok(matches.slice(0, 4).every(m => m.code === matches[0].code), 'four players share one room after cancellation');
  ok(matches[4].code === matches[5].code && matches[4].code !== matches[0].code, 'parallel 2p queue gets a separate room');
  await sleep(100);
  ok(players.every(p => !p.msgs.some(m => m.t === 'matched')), 'no duplicate match notifications');
  for (const p of players) p.ws.close();
}

async function matchmaking2p() {
  const p1 = pid(), p2 = pid();
  const a = client(`/api/match?size=2&pid=${p1}&name=Mia`);
  const q = await a.wait((m) => m.t === 'queued');
  ok(q.waiting === 1, 'queued alone');
  const b = client(`/api/match?size=2&pid=${p2}&name=Max`);
  const ma = await a.wait((m) => m.t === 'matched');
  const mb = await b.wait((m) => m.t === 'matched');
  ok(ma.code === mb.code, `both matched to ${ma.code}`);
  const ra = client(`/api/rooms/${ma.code}/ws?pid=${p1}&name=Mia`);
  await ra.wait((m) => m.t === 'welcome');
  const intruder = client(`/api/rooms/${ma.code}/ws?pid=${pid()}&name=X`);
  ok((await intruder.wait((m) => m.t === 'welcome')).seat === -1, 'non-matched player only watches');
  intruder.ws.close();
  const rb = client(`/api/rooms/${ma.code}/ws?pid=${p2}&name=Max`);
  await rb.wait((m) => m.t === 'welcome');
  const st = await ra.wait((m) => m.room?.phase === 'playing');
  ok(st.room.seats.filter((s) => !s.bot).length === 2, 'matched game auto-started');
  // Play to the end quickly with straight moves... just leave instead.
  rb.send({ t: 'leave' });
  await ra.wait((m) => m.room?.phase === 'ended');
  const saved = await ra.wait(m => m.t === 'replay');
  ok(saved.proof && (await fetch(BASE + '/api/replays/' + saved.code)).status === 404,
    'Quick Match remains on device before publication');
  if (['127.0.0.1', 'localhost'].includes(new URL(BASE).hostname)) {
    const url = BASE + '/api/community';
    const manage = url + '/' + saved.code;
    const headers = { Authorization: 'Bearer ' + saved.publishKey };
    ok((await fetch(manage, { method: 'PUT' })).status === 403, 'share code alone cannot publish');
    const body = JSON.stringify({replay:saved.replay,expires:saved.expires,proof:saved.proof});
    ok((await fetch(manage, { method: 'PUT', headers, body })).ok, 'participant publishes Quick Match');
    const { entries } = await (await fetch(url)).json();
    const entry = entries[0];
    ok(entry.id !== saved.code && entry.names.includes('Mia') && entry.names.includes('Max'),
      'latest gallery entry shows player nicknames with a separate public ID');
    const view = url + '/' + entry.id;
    const replay = await (await fetch(view)).json();
    ok(JSON.stringify(replay.names) === JSON.stringify(saved.replay.names)
      && JSON.stringify(replay.events) === JSON.stringify(saved.replay.events), 'public viewer receives names and moves');
    ok((await fetch(manage, { method: 'DELETE', headers })).ok, 'publisher can unpublish');
    ok((await fetch(view)).status === 404 && (await fetch(BASE + '/api/replays/' + saved.code)).status === 404,
      'unpublishing removes public access without a server copy');
  }
  ra.ws.close();
}

async function spectate() {
  const r = await fetch(BASE + '/api/rooms', { method: 'POST', body: JSON.stringify({ size: 4 }) }).then((r) => r.json());
  const p1 = pid(), p2 = pid();
  const a = client(`/api/rooms/${r.code}/ws?pid=${p1}&name=Host`);
  await a.wait((m) => m.t === 'welcome');
  // A watcher in the lobby doesn't take a seat
  const w = client(`/api/rooms/${r.code}/ws?pid=${pid()}&name=Fan&watch=1`);
  const ww = await w.wait((m) => m.t === 'welcome');
  ok(ww.seat === -1 && ww.spectator && ww.room.seats.filter((s) => !s.empty).length === 1, 'watch=1 joins as watcher');
  ok((await a.wait((m) => m.t === 'room' && m.room.spectators === 1)).room.spectators === 1, 'players see 1 watching');
  const info = await fetch(`${BASE}/api/rooms/${r.code}`).then((r) => r.json());
  ok(info.spectators === 1, 'room info counts watchers');
  // A seated player opening a watch link still gets their seat
  const b = client(`/api/rooms/${r.code}/ws?pid=${p2}&name=Second`);
  await b.wait((m) => m.t === 'welcome');
  b.ws.close();
  await sleep(200);
  const b2 = client(`/api/rooms/${r.code}/ws?pid=${p2}&name=Second&watch=1`);
  const wb2 = await b2.wait((m) => m.t === 'welcome');
  ok(wb2.seat === -1, 'left lobby player with watch link watches');
  b2.ws.close();
  const b3 = client(`/api/rooms/${r.code}/ws?pid=${p2}&name=Second`);
  ok((await b3.wait((m) => m.t === 'welcome')).seat === 1, 'player takes seat 1');
  a.send({ t: 'start' });
  await w.wait((m) => m.t === 'room' && m.room.phase === 'playing');
  ok(true, 'watcher sees the game start');
  // Watchers can't play
  w.send({ t: 'action', a: { type: 'move', x: 4, y: 7 }, ply: 0 });
  w.send({ t: 'start' });
  a.send({ t: 'action', a: { type: 'move', x: 4, y: 7 }, ply: 0 });
  const pl = await w.wait((m) => m.t === 'played');
  ok(pl.seat === 0, 'watcher receives moves, its own move is ignored');
  // Watcher emotes: relayed with their name, rate-limited
  w.send({ t: 'emote', e: '🔥' });
  w.send({ t: 'emote', e: '😂' });
  // The bots may have already greeted the room.
  const em = await a.wait((m) => m.t === 'emote' && m.seat === -1);
  ok(em.seat === -1 && em.name === 'Fan' && em.e === '🔥', 'watcher emote relayed with name');
  await sleep(400);
  ok(!a.msgs.some((m) => m.t === 'emote' && m.seat === -1 && m.e === '😂'), 'second watcher emote dropped');
  // A seated player who rejoins with a watch link still gets their seat back
  b3.ws.close();
  await sleep(200);
  const b4 = client(`/api/rooms/${r.code}/ws?pid=${p2}&name=Second&watch=1`);
  ok((await b4.wait((m) => m.t === 'welcome')).seat === 1, 'player rejoining with watch link keeps seat');
  // Resign: player 2 is out, the game goes on, they keep receiving moves
  b4.send({ t: 'resign' });
  const out = await a.wait((m) => m.t === 'room' && m.room.game?.out[1]);
  ok(out.room.phase === 'playing' && out.room.game.winner === null, 'resign knocks out, game goes on');
  ok(!!(await b4.wait((m) => m.t === 'played', 6000)), 'knocked-out player keeps watching');
  // Cap: 10 watchers
  const crowd = [];
  for (let i = 0; i < 9; i++) {
    const c = client(`/api/rooms/${r.code}/ws?pid=${pid()}&name=C${i}&watch=1`);
    await c.wait((m) => m.t === 'welcome');
    crowd.push(c);
  }
  const extra = client(`/api/rooms/${r.code}/ws?pid=${pid()}&name=Late&watch=1`);
  ok((await extra.wait((m) => m.t === 'error')).code === 'watch_full', '11th watcher turned away');
  a.msgs.length = 0; // only look at what happens from here on
  for (const c of crowd) c.ws.close();
  w.ws.close();
  const after = await a.wait((m) => m.t === 'room' && m.room.spectators === 0, 6000);
  ok(after.room.phase === 'playing', 'watchers leaving changes nothing but the count');
  a.ws.close();
  b4.ws.close();
}

async function undo2p() {
  const r = await fetch(BASE + '/api/rooms', { method: 'POST', body: JSON.stringify({ size: 2 }) }).then((r) => r.json());
  const a = client(`/api/rooms/${r.code}/ws?pid=${pid()}&name=Ann`);
  await a.wait((m) => m.t === 'welcome');
  const b = client(`/api/rooms/${r.code}/ws?pid=${pid()}&name=Ben`);
  await b.wait((m) => m.t === 'welcome');
  const w = client(`/api/rooms/${r.code}/ws?pid=${pid()}&name=Fan&watch=1`);
  await w.wait((m) => m.t === 'welcome');
  a.send({ t: 'start' });
  const st = await a.wait((m) => m.room?.phase === 'playing');
  ok(st.room.undoable === null && st.room.seats[0].undosLeft === 3, 'undo: nothing to undo at the start');
  a.send({ t: 'undo' });
  ok((await a.wait((m) => m.t === 'error')).code === 'undo_none', 'undo: refused with no move yet');
  a.send({ t: 'action', a: { type: 'wall', x: 3, y: 3, o: 'h' }, ply: 0 });
  const pl = await b.wait((m) => m.t === 'played');
  ok(pl.room.undoable === 0, 'undo: Ann may undo her wall');
  b.send({ t: 'undo' });
  ok((await b.wait((m) => m.t === 'error')).code === 'undo_none', 'undo: Ben cannot undo Ann\'s move');
  // Ann asks, Ben says no: the clock pauses, then Ben's turn goes on.
  a.send({ t: 'undo' });
  const ask = await b.wait((m) => m.t === 'room' && m.room.undo);
  ok(ask.room.undo.seat === 0 && ask.room.undo.voters.join() === '1' && ask.room.turnDeadline === null,
    'undo: Ben is asked, turn clock paused');
  ok(!!(await w.wait((m) => m.t === 'room' && m.room.undo)), 'undo: watcher sees the request');
  b.send({ t: 'action', a: { type: 'move', x: 4, y: 1 }, ply: 1 });
  ok((await b.wait((m) => m.t === 'error')).code === 'undo_pending', 'undo: no moves while waiting');
  b.send({ t: 'undoReply', yes: false });
  const no = await a.wait((m) => m.t === 'undoNo');
  ok(no.by === 1 && no.reason === 'declined' && no.room.undo === null && no.room.turnDeadline > Date.now()
    && no.room.game.ply === 1, 'undo: declined, game resumes');
  ok(no.room.undoable === null, 'undo: one request per move');
  a.send({ t: 'undo' });
  ok((await a.wait((m) => m.t === 'error')).code === 'undo_asked', 'undo: cannot ask again for the same move');
  // Ben plays, Ann moves, then asks again and Ben agrees.
  b.send({ t: 'action', a: { type: 'move', x: 4, y: 1 }, ply: 1 });
  await a.wait((m) => m.t === 'played' && m.seat === 1);
  a.send({ t: 'action', a: { type: 'move', x: 4, y: 7 }, ply: 2 });
  await b.wait((m) => m.t === 'played' && m.seat === 0);
  a.send({ t: 'undo' });
  await b.wait((m) => m.t === 'room' && m.room.undo);
  b.send({ t: 'undoReply', yes: true });
  const un = await w.wait((m) => m.t === 'undone');
  ok(un.seat === 0 && un.room.game.ply === 2 && un.room.game.turn === 0 && un.room.game.pawns[0].y === 8
    && un.room.seats[0].undosLeft === 2 && un.room.turnDeadline > Date.now(), 'undo: accepted, Ann to move again');
  ok(!!(await a.wait((m) => m.t === 'undone')), 'undo: Ann sees the rewind');
  // No answer counts as a no.
  a.send({ t: 'action', a: { type: 'move', x: 3, y: 8 }, ply: 2 });
  await b.wait((m) => m.t === 'played' && m.seat === 0);
  a.send({ t: 'undo' });
  const to = await a.wait((m) => m.t === 'undoNo', 14000);
  ok(to.reason === 'timeout' && to.by === null, 'undo: no answer in 10 s is a no');
  for (const c of [a, b, w]) c.ws.close();
}

async function undoVsBots() {
  const r = await fetch(BASE + '/api/rooms', { method: 'POST', body: JSON.stringify({ size: 2 }) }).then((r) => r.json());
  const a = client(`/api/rooms/${r.code}/ws?pid=${pid()}&name=Solo`);
  await a.wait((m) => m.t === 'welcome');
  a.send({ t: 'addBot', seat: 1, level: 'easy' });
  await a.wait((m) => m.t === 'room' && m.room.seats[1].bot);
  a.send({ t: 'start' });
  await a.wait((m) => m.room?.phase === 'playing');
  a.send({ t: 'action', a: { type: 'move', x: 4, y: 7 }, ply: 0 });
  const bot = await a.wait((m) => m.t === 'played' && m.seat === 1, 6000);
  ok(bot.room.undoable === 0, 'undo vs bot: still possible after the bot replied');
  a.send({ t: 'undo' });
  const un = await a.wait((m) => m.t === 'undone');
  ok(un.room.game.ply === 0 && un.room.game.turn === 0 && un.room.game.pawns[0].y === 8,
    'undo vs bot: bot agrees at once, both moves taken back');
  a.ws.close();
}

async function timeoutAndTakeover() {
  // Slow (about 65s): turn timeout auto-move, then disconnect -> bot takeover.
  const r = await fetch(BASE + '/api/rooms', { method: 'POST', body: JSON.stringify({ size: 2 }) }).then((r) => r.json());
  const p1 = pid(), p2 = pid();
  const a = client(`/api/rooms/${r.code}/ws?pid=${p1}&name=Slow`);
  await a.wait((m) => m.t === 'welcome');
  const b = client(`/api/rooms/${r.code}/ws?pid=${p2}&name=Gone`);
  await b.wait((m) => m.t === 'welcome');
  a.send({ t: 'start' });
  await a.wait((m) => m.room?.phase === 'playing');
  const auto = await a.wait((m) => m.t === 'played', 35000);
  ok(auto.auto && auto.seat === 0 && auto.room.seats[0].timeouts === 1, 'timeout made an auto move');
  b.ws.close();
  const tk = await a.wait((m) => m.room?.seats[1].takeover, 35000);
  ok(tk.room.seats[1].bot, 'bot took over after reconnect window');
  const room = tk.room.game;
  if (room.turn === 0) {
    const mv = room.pawns[0];
    a.send({ t: 'action', a: { type: 'move', x: mv.x, y: mv.y - 1 }, ply: room.ply });
  }
  const botMove = await a.wait((m) => m.t === 'played' && m.seat === 1, 5000);
  ok(!!botMove, 'takeover bot played');
  const back = client(`/api/rooms/${r.code}/ws?pid=${p2}&name=Gone`);
  await back.wait(m => m.t === 'welcome');
  back.send({ t: 'leave' });
  const saved = await a.wait(m => m.t === 'replay');
  const control = saved.replay.events.filter(e => e.t === 'control' && e.seat === 1);
  ok(control.length === 2 && control[0].bot && !control[1].bot, 'replay captures bot takeover and return');
  back.ws.close();
  a.ws.close();
}

async function leaderboardCheck(winnerPid) {
  await sleep(500);
  const lb = await fetch(BASE + '/api/leaderboard').then((r) => r.json());
  ok(Array.isArray(lb) && lb.length > 0, `leaderboard has ${lb.length} rows`);
  const hall = await fetch(BASE + '/api/hall-of-fame').then(r => r.json());
  ok(hall.champion?.value === lb[0].rating && !('id' in hall.champion), 'Hall of Fame shows public Elo leader');
  const prof = await fetch(`${BASE}/api/profile/${winnerPid}`).then((r) => r.json());
  ok(prof.wins >= 1 && prof.rating > 1000 && prof.recent.length >= 1, `profile rating ${prof.rating}`);
}

async function presenceCheck() {
  const beat = (body) => fetch(BASE + '/api/presence', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const before = await fetch(BASE + '/api/presence').then((r) => r.json());
  const a = pid(), b = pid(), c = pid();
  await beat({ pid: a, state: 'menu' });
  await beat({ pid: b, state: 'queue' });
  const after = await beat({ pid: c, state: 'local', people: 3 }).then((r) => r.json());
  ok(after.online - before.online === 5 && after.playing - before.playing === 3 && after.queue - before.queue === 1,
    `presence counts ${JSON.stringify(after)}`);
  const again = await beat({ pid: a, state: 'bot' }).then((r) => r.json());
  ok(again.online === after.online && again.playing === after.playing + 1, 'presence: same guest counted once');
  ok((await beat({ pid: 'x', state: 'menu' })).status === 400, 'presence rejects bad input');
}

async function liveList() {
  const live = () => fetch(BASE + '/api/live').then((r) => r.json());
  const listed = async (code) => (await live()).games.some((g) => g.code === code);
  ok((await fetch(BASE + '/api/live', { method: 'POST', body: '{}' })).status === 405, 'live list is read-only from outside');

  // Room-code games are listed by default unless the host opts out.
  const mk = () => fetch(BASE + '/api/rooms', { method: 'POST', body: JSON.stringify({ size: 2 }) }).then((r) => r.json());
  const hidden = await mk();
  const h = client(`/api/rooms/${hidden.code}/ws?pid=${pid()}&name=Shy`);
  const hw = await h.wait((m) => m.t === 'welcome');
  ok(hw.room.listed === true, 'room-code games default to listed');
  // Verify both directions, then start with listing disabled.
  for (const on of [false, true, false]) {
    h.send({ t: 'listed', on });
    await h.wait((m) => m.t === 'room' && m.room.listed === on);
  }
  h.send({ t: 'start' });
  await h.wait((m) => m.room?.phase === 'playing');
  await sleep(300);
  ok(!(await listed(hidden.code)), 'private game not listed');
  h.send({ t: 'leave' });
  h.ws.close();

  const pub = await mk();
  const host = client(`/api/rooms/${pub.code}/ws?pid=${pid()}&name=Proud`);
  await host.wait((m) => m.t === 'welcome');
  const guestPid = pid();
  const other = client(`/api/rooms/${pub.code}/ws?pid=${guestPid}&name=Pal`);
  await other.wait((m) => m.t === 'welcome');
  other.send({ t: 'listed', on: false });
  ok((await other.wait((m) => m.t === 'error')).code === 'forbidden', 'only the host can change listing');
  ok(!(await listed(pub.code)), 'lobby is not listed yet');
  host.send({ t: 'start' });
  await host.wait((m) => m.room?.phase === 'playing');
  await sleep(300);
  const entry = (await live()).games.find((g) => g.code === pub.code);
  ok(entry && entry.players.map((p) => p.name).join() === 'Proud,Pal' && !entry.matchmade, `public game listed ${JSON.stringify(entry)}`);
  const presence = await fetch(BASE + '/api/presence').then((r) => r.json());
  ok(presence.games >= 1, `presence counts live games (${presence.games})`);
  const w = client(`/api/rooms/${pub.code}/ws?pid=${pid()}&name=Fan&watch=1`);
  ok((await w.wait((m) => m.t === 'welcome')).spectator, 'watch from the list');
  other.send({ t: 'leave' });
  await host.wait((m) => m.room?.phase === 'ended');
  await sleep(300);
  ok(!(await listed(pub.code)), 'finished game leaves the list');
  w.ws.close(); host.ws.close(); other.ws.close();

  // Quick Match games are always listed.
  const p1 = pid(), p2 = pid();
  const a = client(`/api/match?size=2&pid=${p1}&name=Kai`);
  await a.wait((m) => m.t === 'queued');
  const b = client(`/api/match?size=2&pid=${p2}&name=Lou`);
  const { code } = await a.wait((m) => m.t === 'matched');
  const ra = client(`/api/rooms/${code}/ws?pid=${p1}&name=Kai`);
  const rb = client(`/api/rooms/${code}/ws?pid=${p2}&name=Lou`);
  await ra.wait((m) => m.room?.phase === 'playing');
  await sleep(300);
  const q = (await live()).games.find((g) => g.code === code);
  ok(q?.matchmade === true, 'quick match listed');
  rb.send({ t: 'leave' });
  await ra.wait((m) => m.room?.phase === 'ended');
  await sleep(300);
  ok(!(await listed(code)), 'quick match leaves the list when it ends');
  for (const c of [a, b, ra, rb]) c.ws.close();
}

async function onlineBadges() {
  const { code } = await fetch(BASE + '/api/rooms', {
    method: 'POST', body: JSON.stringify({ size: 2 }),
  }).then(r => r.json());
  const join = async (name, watch = false) => {
    const id = pid();
    const session = await fetch(BASE + '/api/achievements?pid=' + id, { method: 'POST' });
    const proof = session.headers.get('X-Hall-Proof');
    const headers = { cookie: session.headers.get('set-cookie').split(';')[0] };
    const path = `/api/rooms/${code}/ws?pid=${id}&name=${name}${watch ? '&watch=1' : ''}`;
    const connect = async () => {
      const c = client(path, headers);
      await c.wait(m => m.t === 'welcome');
      return c;
    };
    const progress = () => fetch(BASE + '/api/achievements?pid=' + id, { headers }).then(r => r.json());
    return { c: await connect(), connect, progress, id, proof };
  };
  const a = await join('Sun'), b = await join('Moon'), w = await join('Watch', true);
  try {
    a.c.send({ t: 'start' });
    await b.c.wait(m => m.room?.phase === 'playing');
    a.c.send({ t: 'action', ply: 0, a: { type: 'wall', x: 1, y: 3, o: 'h' } });
    await b.c.wait(m => m.t === 'played');
    a.c.send({ t: 'undo' });
    await b.c.wait(m => m.room?.undo);
    b.c.send({ t: 'undoReply', yes: true });
    await a.c.wait(m => m.t === 'undone');
    a.c.ws.close();
    a.c = await a.connect();
    a.c.send({ t: 'action', ply: 0, a: { type: 'move', x: 4, y: 7 } });
    await b.c.wait(m => m.t === 'played' && m.room.game.ply === 1);
    b.c.send({ t: 'resign' });
    const badge = await a.c.wait(m => m.t === 'badges');
    const result = await a.progress();
    ok(badge.ids.join() === 'warrior' && result.wallless === 1 && result.walls === 0,
      'badges: server awards a wallless win after undo and reconnect');
    ok(!(await w.progress()).earned.length && !w.c.msgs.some(m => m.t === 'badges')
      && !b.c.msgs.some(m => m.t === 'badges'), 'badges: delivery is private');
    const preview = proof => fetch(BASE + '/api/hall-of-fame?card=champion&pid=' + a.id,
      { headers: { 'X-Hall-Proof': proof } }).then(r => r.json());
    ok((await preview(a.proof)).entry?.mine === true && !(await preview(b.proof)).entry?.mine,
      'hall: only the original card proof restores export after cookie loss');
    a.c.send({ t: 'rematch' });
    b.c.send({ t: 'rematch' });
    await a.c.wait(m => m.room?.phase === 'playing' && m.room.game.ply === 0 && m.room.game.turn === 1);
    b.c.send({ t: 'action', ply: 0, a: { type: 'wall', x: 2, y: 2, o: 'v' } });
    await a.c.wait(m => m.t === 'played' && m.seat === 1);
    b.c.send({ t: 'resign' });
    for (let i = 0; i < 30 && (await a.progress()).wallless < 2; i++) await sleep(100);
    const next = await a.progress();
    ok(next.wallless === 2 && next.earned.join() === 'warrior' && (await b.progress()).walls === 1
      && !a.c.msgs.some(m => m.t === 'badges'), 'badges: rematch counts without a second reward');
  } finally {
    for (const user of [a, b, w]) user.c.ws.close();
  }
}

async function wardrobeRoom(hat = 'dragon') {
  const { code } = await fetch(BASE + '/api/rooms', {
    method: 'POST', body: JSON.stringify({ size: 2 }),
  }).then(r => r.json());
  const connect = async (name, query) => {
    const c = client(`/api/rooms/${code}/ws?pid=${pid()}&name=${name}&${query}`);
    await c.wait(m => m.t === 'welcome');
    return c;
  };
  const dance = { butterfly: 'prism', worldtree: 'grove', genesis: 'eclipse' }[hat] ?? 'awakening';
  const skin = hat === 'butterfly' ? 'geto' : 'gojo';
  const a = await connect('Sky', `cos=${hat}.magma.${dance}&wear=1.knight.ember.sunmark.chick&fx=1${skin === 'geto' ? 6 : 4}1321`);
  const secondary = hat === 'worldtree' ? 'levitate' : hat === 'genesis' ? 'crosscut' : 'supernova';
  const kawaii = hat === 'adaptation';
  const princess = {
    hat: 'mochi-crown', wall: 'candy-kingdom', dance: secondary, outfit: 'princess', wings: 'cherub',
    face: 'bandage', pet: 'dream-dragon', skin: 'bubblegum', aura: 'ribbon', trail: 'cotton', victory: 'hearts',
  };
  const matchesPrincess = cos => Object.entries(princess).every(([key, id]) => cos[key] === id);
  const b = await connect('Moon', kawaii
    ? `cos=mochi-crown.candy-kingdom.${secondary}&wear=1.princess.cherub.bandage.dream-dragon&fx=178503`
    : `cos=universe.galaxy.${secondary}${secondary === 'supernova' ? '' : '&fx=156112'}`);
  const w = await connect('Star', 'watch=1');
  const clients = [a, b, w];
  const snapshots = [];
  const sync = async (pred, label) => {
    const replies = await Promise.all(clients.map(c => c.wait(pred)));
    const rooms = replies.map(m => m.room);
    const state = rooms[0].game;
    ok(rooms.every(r => JSON.stringify(r.game) === JSON.stringify(state)
      && r.seats[0].cos.hat === hat && r.seats[0].cos.dance === dance
      && r.seats[0].cos.skin === skin && r.seats[0].cos.aura === 'volt' && r.seats[1].cos.dance === secondary
      && (kawaii ? matchesPrincess(r.seats[1].cos) : secondary === 'supernova' ? !r.seats[1].cos.skin : r.seats[1].cos.skin === 'sukuna' && r.seats[1].cos.aura === 'rift-red')
      && r.seats[0].cos.trail === 'echo' && r.seats[0].cos.spawn === 'phase' && r.seats[0].cos.victory === 'nova'
      && r.seats[0].cos.pet === 'chick' && r.seats[0].cos.face === 'sunmark'
      && r.seats[0].cos.wings === 'ember' && r.seats[0].cos.outfit === 'knight' && (kawaii || (!r.seats[1].cos.pet && r.seats[1].cos.wall === 'galaxy'))),
      'wardrobe: two players and spectator agree on ' + label);
    snapshots.push(state);
    return state;
  };
  try {
    a.send({ t: 'start' });
    let game = await sync(m => m.t === 'room' && m.room.phase === 'playing', 'start');
    const play = async action => {
      clients[game.turn].send({ t: 'action', a: action, ply: game.ply });
      game = await sync(m => m.t === 'played', action.o || 'move');
    };
    await play({ type: 'wall', x: 1, y: 2, o: 'h' });
    await play({ type: 'wall', x: 6, y: 4, o: 'v' });
    b.send({ t: 'undo' });
    await a.wait(m => m.t === 'room' && m.room.undo);
    a.send({ t: 'undoReply', yes: true });
    game = await sync(m => m.t === 'undone', 'undo');
    ok(game.walls.length === 1, 'wardrobe: only horizontal wall remains');
    for (let y = 7; y >= 2; y--) {
      await play({ type: 'move', x: 3, y: 7 - y });
      await play({ type: 'move', x: 4, y });
    }
    b.send({ t: 'resign' });
    const final = await sync(m => m.room?.phase === 'ended', 'resignation');
    const { replay } = await a.wait(m => m.t === 'replay');
    ok(final.winner === 0 && replay.info.seats[0].cos.hat === hat && replay.info.seats[0].cos.dance === dance
      && replay.info.seats[0].cos.skin === skin && replay.info.seats[0].cos.victory === 'nova'
      && replay.info.seats[0].cos.pet === 'chick' && replay.info.seats[0].cos.wings === 'ember'
      && (kawaii ? matchesPrincess(replay.info.seats[1].cos) : replay.info.seats[1].cos.hat === 'universe'), 'wardrobe: replay retains outfits');
    a.send({ t: 'rematch' });
    b.send({ t: 'rematch' });
    const next = await sync(m => m.room?.phase === 'playing' && m.room.game.ply === 0, 'rematch');
    ok(next.turn === 1 && !next.walls.length && next.winner === null, 'wardrobe: fresh round');
    // Run the same TypeScript functions as the client without opening a dev port.
    const { createServer } = await import('vite');
    const runner = await createServer({
      configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, watch: null },
    });
    try {
      const { frames } = await runner.ssrLoadModule('/src/shared/replay.ts');
      const { distances } = await runner.ssrLoadModule('/src/shared/rules.ts');
      const { evolutionStage } = await runner.ssrLoadModule('/src/shared/evolution.ts');
      const form = state => evolutionStage(distances(state)[0], state.winner === 0);
      const stages = frames(replay).map(form);
      ok(stages.join() === snapshots.slice(0, -1).map(form).join()
        && [...new Set(stages)].join() === '0,1,2,3' && form(next) === 0,
      'wardrobe: every replay frame matches live evolution, rematch resets to egg');
    } finally {
      await runner.close();
    }
  } finally {
    for (const c of clients) c.ws.close();
  }
}

try {
  if (process.argv.includes('--badges')) await onlineBadges();
  else if (process.argv.includes('--wardrobe')) {
    for (const hat of ['dragon', 'butterfly', 'worldtree', 'genesis', 'adaptation']) await wardrobeRoom(hat);
  }
  else {
    await presenceCheck();
    await liveList();
    const winner = await privateRoom2p();
    await botGame4p();
    await matchmakingBurst();
    await matchmaking2p();
    await spectate();
    await undo2p();
    await undoVsBots();
    await leaderboardCheck(winner);
    if (process.argv.includes('--slow')) await timeoutAndTakeover();
  }
} catch (e) {
  console.error(e); failures++;
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
