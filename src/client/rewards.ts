import { REWARDS } from '../shared/achievements';
import { guest } from './guest';

type Reward = typeof REWARDS[number];
const memory = new Map<string, string>();

export function selectedRewards() {
  const prefix = 'qp.reward.' + guest().id + '.';
  return REWARDS.filter(r => {
    const key = prefix + r.kind;
    if (memory.has(key)) return memory.get(key) === r.id;
    try { return localStorage.getItem(key) === r.id; }
    catch { return false; }
  });
}

export function toggleReward(reward: Reward) {
  const key = 'qp.reward.' + guest().id + '.' + reward.kind;
  const id = selectedRewards().includes(reward) ? '' : reward.id;
  try {
    localStorage.setItem(key, id);
    memory.delete(key);
  } catch { memory.set(key, id); }
}
