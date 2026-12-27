import type { Mark } from '../../shared/protocol';
import type { Pos } from '../../shared/rules';
import { key } from '../../shared/team';

/** Active hints are numbered oldest-to-newest per sender, not by packet order across senders. */
export interface TeamHint extends Mark {
  id: string;
  number: number;
  inner: boolean;
  badgeX: number;
  badgeY: number;
}

export function teamHints(marks: readonly Mark[], pawns: readonly Pos[]): TeamHint[] {
  const counts = new Map<number, number>();
  const hints = marks.map(mark => {
    const number = (counts.get(mark.seat) ?? 0) + 1;
    counts.set(mark.seat, number);
    return { ...mark, id: mark.seat + ':' + key(mark.target), number, inner: false, badgeX: 0, badgeY: 0 };
  }).sort((a, b) => a.seat - b.seat || a.number - b.number);
  const seen = new Set<string>();
  const clusters = new Map<string, TeamHint[]>();
  for (const hint of hints) {
    const t = hint.target;
    const targetKey = key(t);
    hint.inner = seen.has(targetKey);
    seen.add(targetKey);
    // Also separate badges for perpendicular walls at the same anchor, or a cell and pawn
    // occupying the same square. Two senders can mark the same target independently.
    const pos = t.type === 'pawn' ? pawns[t.seat] : t;
    if (!pos) continue;
    const clusterKey = `${t.type === 'wall' ? 'wall' : 'cell'}:${pos.x},${pos.y}`;
    const cluster = clusters.get(clusterKey) ?? [];
    cluster.push(hint);
    clusters.set(clusterKey, cluster);
  }
  for (const cluster of clusters.values()) {
    const onPawn = cluster.some(m => m.target.type === 'pawn');
    cluster.forEach((hint, i) => {
      if (cluster.length === 1) {
        if (onPawn) { hint.badgeX = 34; hint.badgeY = -34; }
        else if (hint.target.type === 'move') { hint.badgeX = 24; hint.badgeY = -24; }
        return;
      }
      const rows = Math.ceil(cluster.length / 2);
      const inRow = Math.min(2, cluster.length - Math.floor(i / 2) * 2);
      hint.badgeX = (i % 2 - (inRow - 1) / 2) * 50;
      hint.badgeY = (Math.floor(i / 2) - (rows - 1) / 2) * 50;
      if (onPawn) hint.badgeY -= 35;
    });
  }
  return hints;
}
