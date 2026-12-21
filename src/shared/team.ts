import { canPlaceWall, team, type GameState } from './rules';
import type { Target, Mark } from './protocol';

export function validTarget(s: GameState, seat: number, t: Target): boolean {
  if (!s.formation || s.out[seat] || s.winner !== null || !t) return false;
  if (t.type === 'pawn') return Number.isInteger(t.seat) && s.out[t.seat] === false;
  if (![t.x, t.y].every((n) => Number.isInteger(n) && n >= 0 && n < 9)) return false;
  if (t.type === 'move') return true;
  return (
    t.type === 'wall' &&
    (t.o === 'h' || t.o === 'v') &&
    s.wallsLeft.some(
      (n, i) =>
        n > 0 && !s.out[i] && team(s.formation!, i) === team(s.formation!, seat) && canPlaceWall(s, i, t),
    )
  );
}
export function key(t: Target) {
  return t.type === 'pawn' ? 'p' + t.seat : (t.type === 'wall' ? t.o : 'm') + t.x + ',' + t.y;
}
export function toggle(marks: Mark[], seat: number, target: Target) {
  const others = marks.filter((m) => m.seat !== seat);
  const mine = marks.filter((m) => m.seat === seat);
  const rest = mine.filter((m) => key(m.target) !== key(target));
  if (rest.length === mine.length) rest.push({ seat, target });
  return others.concat(rest.slice(-3));
}
export function expire(s: GameState, marks: Mark[], acted?: number) {
  return marks.filter(
    (m) =>
      validTarget(s, m.seat, m.target) &&
      (acted === undefined || acted === m.seat || team(s.formation!, acted) !== team(s.formation!, m.seat)),
  );
}
