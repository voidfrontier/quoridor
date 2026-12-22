import { expect, it } from 'vitest';
import { gsap } from 'gsap';
import { ALL_ITEMS } from '../src/shared/cosmetics';
import { danceState, danceTrack } from '../src/client/game/dances';
import { layers } from '../src/client/game/rig';
import { item as hat, crown } from '../.agents/skills/wardrobe/assets/templates/hat';
import { item as skin, frost } from '../.agents/skills/wardrobe/assets/templates/skin';
import { item as dance, frostHop } from '../.agents/skills/wardrobe/assets/templates/dance';

it('keeps example assets separate from the live catalog and resets the example dance', () => {
  for (const example of [hat, skin, dance]) expect(ALL_ITEMS).not.toContain(example);
  expect(crown.length).toBeGreaterThan(0);
  expect(layers).toContain(frost.layer);
  const p = danceState(),
    t = danceTrack();
  const tl = frostHop(gsap.timeline({ paused: true }), p, t);
  try {
    expect(tl.duration()).toBeCloseTo(1.2);
    tl.time(0.5, true);
    expect(p.lift).toBeCloseTo(30);
    tl.time(0.1, true).progress(1, true);
    expect(p).toMatchObject(danceState());
    expect(t.jelly).toMatchObject(danceTrack().jelly);
  } finally {
    tl.kill();
  }
});
