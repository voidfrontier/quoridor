import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
const base = `http://127.0.0.1:${Number(process.argv[2] || 8794)}/api/`;
const ids = Array.from({ length: 8 }, () => crypto.randomUUID());
async function run(n, walk = false) {
  let path = 'cups';
  async function post(action, i = 0) {
    const res = await fetch(base + path, {
      method: 'POST',
      body: JSON.stringify({ action, pid: ids[i], name: 'Test' + i, title: 'Bonus test', wait: 30, seed: 1 }),
    });
    assert.equal(res.status, 200);
    return (await res.json()).cup;
  }
  const { id } = await post('create');
  path += '/' + id;
  for (let i = 0; i < n; i++) await post('join', i);
  await post('start');
  const feed = new WebSocket(base.replace('http', 'ws') + path);
  let state;
  feed.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.game) state.games[m.index] = m.game;
    else state = m;
  };
  async function wait(test) {
    for (let i = 0; i < (walk ? 420 : 120); i++) {
      if (test()) return;
      await pause(100);
    }
    throw Error(JSON.stringify(state));
  }
  for (let r = 1; r <= Math.log2(n); r++) {
    await wait(() => state?.round === r && state.games.every((g) => g.room));
    await Promise.all(
      state.games.map(async (g) => {
        let ready = false;
        const peers = [g.a, g.b].slice(0, walk ? 1 : 2).map((i) => {
          const ws = new WebSocket(
            base.replace('http', 'ws') + 'rooms/' + g.room + '/ws?pid=' + ids[i] + '&name=Test' + i,
          );
          ws.onmessage = (e) => {
            if (JSON.parse(e.data).room?.phase === 'playing') ready = true;
          };
          return ws;
        });
        if (!walk) {
          await wait(() => ready);
          peers[1].send(JSON.stringify({ t: 'leave' }));
        }
        await wait(
          () =>
            state.phase === 'Finished' ||
            state.round !== r ||
            state.games.some((x) => x.a === g.a && x.winner === g.a),
        );
        peers.forEach((ws) => ws.close());
      }),
    );
  }
  assert.equal(state.phase, 'Finished');
  feed.close();
  return (await fetch(base + 'profile/' + ids[0])).json();
}
const a = await run(8);
assert.equal(a.games, 3);
assert.equal(a.recent[2].ratingChange, 28);
const b = await run(8);
assert.equal(b.games, 6);
assert.ok(b.recent[2].ratingChange <= 16);
console.log('Eight players, parallel rooms, Elo bonus cap OK');
const c = await run(2, true);
assert.equal(c.rating, b.rating);
assert.equal(c.games, 6);
assert.equal(c.trophies.length, 3);
console.log('Walkover OK');
