import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
const base = `http://127.0.0.1:${Number(process.argv[2] || 8794)}/api/`;
const ids = [crypto.randomUUID(), crypto.randomUUID()];
let path = 'cups';
async function call(action, i = 0) {
  const res = await fetch(base + path, {
    method: 'POST',
    body: JSON.stringify({
      action,
      title: 'Local Cup',
      pid: ids[i],
      name: 'Guest' + i,
      targets: '2',
      wait: 30,
    }),
  });
  assert.equal(res.status, 200);
  return (await res.json()).cup;
}
const { id } = await call('create');
path += '/' + id;
await call('join');
await call('join', 1);
const feed = new WebSocket(base.replace('http', 'ws') + path);
let state;
feed.onmessage = (e) => {
  const update = JSON.parse(e.data);
  if (update.game) state.games[update.index] = update.game;
  else state = update;
};
async function until(test) {
  for (let i = 0; i < 100; i++) {
    if (test()) return;
    await delay(100);
  }
  throw Error('Timeout ' + JSON.stringify(state));
}
await until(() => state);
await call('start');
let last;
for (let i = 0; i < 2; i++) {
  await until(() => state.games[0]?.room && state.games[0].room !== last);
  last = state.games[0].room;
  let started = false;
  const peers = ids.map((pid, k) => {
    const ws = new WebSocket(
      base.replace('http', 'ws') + 'rooms/' + last + '/ws?pid=' + pid + '&name=Guest' + k,
    );
    ws.onmessage = (e) => {
      if (JSON.parse(e.data).room?.phase === 'playing') started = true;
    };
    return ws;
  });
  await until(() => started);
  peers[0].send(JSON.stringify({ t: 'leave' }));
  await until(() => state.games[0]?.room !== last);
  peers.forEach((ws) => ws.close());
}
assert.equal(state.phase, 'Finished');
const profile = await (await fetch(base + 'profile/' + ids[1])).json();
assert.equal(profile.games, 1);
assert.equal(profile.trophies[0].id, id);
assert.equal(profile.rating, 1016);
feed.close();
console.log('BO3, automatic advancement, rating and trophy OK');
