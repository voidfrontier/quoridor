import { gsap } from 'gsap';
import { expect, it, describe } from 'vitest';
import { choreograph, danceState, danceTrack, type Cue } from '../src/client/game/dances';
import { DANCES, decodeCosmetics, encodeCosmetics } from '../src/shared/cosmetics';

function sample(id: string, rotation = 0) {
  const state = danceState(),
    track = danceTrack();
  const cues: Cue[] = [];
  state.body.rotation = rotation;
  const tl = choreograph(
    gsap.timeline({ paused: true }),
    id,
    state,
    track,
    (cue) => cues.push(cue),
    rotation,
  );
  return { tl, state, track, cues };
}
describe('shared victory choreography', () => {
  const timing: Record<string, number> = {
    classic: 4.02,
    wiggle: 2.39,
    jelly: 3.14,
    flip: 1.95,
    disco: 2.8,
    tornado: 2.15,
    rocket: 2.15,
    awakening: 2.35,
    supernova: 2.35,
    blossoms: 2.35,
    prism: 2.28,
    grove: 2.28,
    eclipse: 2.28,
    meltdown: 2.74,
    levitate: 2.8,
    crosscut: 2.12,
  };
  it.each(DANCES)('keeps $id aligned with a rotated board', ({ id }) => {
    const a = sample(id),
      b = sample(id, -Math.PI / 2);
    expect(a.tl.duration()).toBeCloseTo(timing[id]);
    for (let n = 0; n <= 20; n++) {
      a.tl.progress(n / 20);
      b.tl.progress(n / 20);
      expect(a.state.lift).toBeCloseTo(b.state.lift);
      expect(a.state.sway).toBeCloseTo(b.state.sway);
      expect(a.state.body.rotation - b.state.body.rotation).toBeCloseTo(Math.PI / 2);
      expect(a.state.body.scale.x).toBeGreaterThan(0);
      expect(a.state.body.scale.y).toBeGreaterThan(0);
    }
    expect(a.state.lift).toBeCloseTo(0);
    if (['awakening', 'supernova', 'blossoms'].includes(id)) {
      expect(a.track.alpha).toBe(0);
      expect(a.track.progress).toBe(1);
    }
    if (['prism', 'grove', 'eclipse'].includes(id)) expect(a.cues).toEqual(['magic', 'magic', 'magic']);
    if (id === 'flip') expect(a.cues).toEqual(['land', 'land', 'land']);
    a.tl.kill();
    b.tl.kill();
  });
  it.each(['levitate', 'crosscut'])('restores %s after a backwards seek', (id) => {
    const { tl, track, state } = sample(id);
    tl.progress(0.5, true);
    expect(track.jelly.expression).not.toBe('normal');
    tl.progress(0.1, true).progress(1, true);
    expect(track.jelly).toMatchObject(danceTrack().jelly);
    expect(state.sway).toBe(0);
    tl.kill();
  });
  it('plays Meltdown in order and permits silent backward seeking', () => {
    const { state, track, tl, cues } = sample('meltdown');
    tl.time(0.2);
    expect(track.jelly.expression).toBe('shock');
    tl.time(1);
    expect(track.jelly.melt).toBe(1);
    expect(track.bubbles).toBeCloseTo(0.25);
    tl.time(1.52);
    expect(state.lift).toBeCloseTo(52);
    expect(track.bubbles).toBe(-1);
    tl.time(2.5);
    expect(track.jelly.expression).toBe('wink');
    tl.progress(1);
    expect(track.jelly.expression).toBe('normal');
    expect(track.jelly.melt).toBe(0);
    expect(track.jelly.hatLift).toBe(0);
    tl.time(1, true);
    expect(track.jelly.melt).toBe(1);
    expect(track.bubbles).toBeCloseTo(0.25);
    expect(cues).toEqual(['jump', 'land']);
    tl.kill();
  });
  it('supports the existing room payload for Meltdown', () => {
    const c = { hat: 'universe', wall: 'magma', dance: 'meltdown' };
    expect(decodeCosmetics(encodeCosmetics(c))).toEqual(c);
  });
});
