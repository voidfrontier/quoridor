import { slots, startOf } from '../shared/rules';
import { COLORS, type Choice, type RoomView } from '../shared/protocol';
import type { RoomConnection } from './net';
import './team.css';

export function colorSeat(room: RoomView, i: number) {
  return room.battle && room.battle !== 'Random' ? slots[room.battle].indexOf(i) : i;
}
export function teamLobby(room: RoomView, me: number) {
  const f = room.battle;
  if (!f) return '';
  const host = me === room.hostSeat && !room.matchmade;
  const preview =
    f === 'Random'
      ? '<strong>?</strong>'
      : slots[f]
          .map((slot, i) => {
            const { x, y } = startOf(4, i, f);
            return `<b style="left:${((x + 0.5) * 100) / 9}%;top:${((y + 0.5) * 100) / 9}%;background:${COLORS[i]};opacity:${room.seats[slot].empty ? 0.4 : 1}">${['A1', 'A2', 'B1', 'B2'][slot]}</b>`;
          })
          .join('');
  return `<div class="battle-lobby">
 <div class="battle-map">${preview}</div>
 <div><b>2v2 Team Battle</b><p class="muted">First teammate across wins · Unrated</p>
 <select aria-label="Formation" class="team-choice" ${host ? '' : 'disabled'}>${['Opposite', 'Parallel', 'Adjacent', 'Random'].map((v) => `<option ${f === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
 ${host ? '<button class="btn small white" data-team="shuffle">Shuffle teams</button>' : ''}</div></div>`;
}

export function slotControls(room: RoomView, i: number, me: number) {
  if (!room.battle) return '';
  const swap = room.swap;
  if (me < 0 || room.matchmade) return '';
  if (swap) {
    if (i !== swap.from) return '';
    if (me === swap.to)
      return '<button class="btn small green" data-team="yes">Accept swap</button><button class="btn small white" data-team="no">Decline</button>';
    return me === i ? '<button class="btn small white" data-team="no">Cancel swap</button>' : '';
  }
  return i === me
    ? ''
    : `<button class="btn small white" data-team="${i}">${room.seats[i].empty ? 'Join' : 'Swap'}</button>`;
}
export function bindTeam(node: HTMLElement, conn: RoomConnection) {
  node
    .querySelector<HTMLSelectElement>('.team-choice')
    ?.addEventListener('change', (e) =>
      conn.send({ t: 'formation', choice: (e.target as HTMLSelectElement).value as Choice }),
    );
  node.querySelectorAll<HTMLElement>('[data-team]').forEach(
    (b) =>
      (b.onclick = () => {
        const v = b.dataset.team!;
        if (v === 'shuffle') conn.send({ t: 'shuffle' });
        else if (v === 'yes' || v === 'no') conn.send({ t: 'answer', yes: v === 'yes' });
        else conn.send({ t: 'swap', to: Number(v) });
      }),
  );
}
