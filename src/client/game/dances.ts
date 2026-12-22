import { gsap } from 'gsap';
import { rest } from './jelly';

// Both renderers use the same board-unit transforms. Only the viewport and audio differ.
export function danceState() {
  return { lift: 0, sway: 0, body: { rotation: 0, scale: { x: 1, y: 1 } } };
}
export type DanceState = ReturnType<typeof danceState>;
export type Cue = 'land' | 'slam' | 'jump' | 'burst' | 'magic' | 'disco' | 'fire' | 'spin';
export function danceTrack() {
  return { progress: 0, alpha: 1, jelly: { ...rest }, bubbles: -1 };
}
export type DanceTrack = ReturnType<typeof danceTrack>;

export const jellyDance = (id: string) => ['meltdown', 'levitate', 'crosscut'].includes(id);

export function choreograph(
  tl: gsap.core.Timeline,
  id: string,
  p: DanceState,
  track: DanceTrack,
  emit: (cue: Cue, index?: number) => void = () => {},
  r0 = 0,
) {
  switch (id) {
    case 'awakening':
    case 'blossoms':
    case 'supernova':
      tl.to(track, { progress: 1, duration: 2, ease: 'power1.inOut' }).to(track, {
        alpha: 0,
        duration: 0.35,
      });
      break;
    case 'levitate': {
      const j = track.jelly;
      tl.set(j, { expression: 'focus' })
        .to(j, { squash: 0.24, bend: -4, duration: 0.3, ease: 'power2.in' })
        .add(() => emit('jump'))
        .to(p, { lift: 54, duration: 0.5, ease: 'power3.out' })
        .to(j, { squash: -0.14, bend: 0, hatLift: 12, duration: 0.5 }, '<')
        .set(j, { expression: 'laugh' })
        .to(p, { sway: 14, duration: 0.3, ease: 'sine.inOut' })
        .to(p, { sway: -14, duration: 0.6, ease: 'sine.inOut' })
        .to(p, { sway: 0, duration: 0.3, ease: 'sine.inOut' })
        .to(j, { twist: 5, wave: 0.12, duration: 0.3, yoyo: true, repeat: 3 }, 0.8)
        .to(p, { lift: 0, duration: 0.32, ease: 'power2.in' }, 2)
        .add(() => emit('land'))
        .to(j, { squash: 0.22, hatLift: 0, duration: 0.08 })
        .to(j, { squash: 0, duration: 0.4, ease: 'elastic.out(1,.45)' })
        .set(j, { expression: 'normal' })
        .to(track, { progress: 1, duration: 2.8, ease: 'none' }, 0);
      break;
    }
    case 'crosscut': {
      const j = track.jelly;
      tl.set(j, { expression: 'focus' }).to(j, { squash: 0.2, bend: -9, duration: 0.32 });
      for (const d of [1, -1, 1]) {
        tl.to(p, { sway: d * 24, lift: 19, duration: 0.16, ease: 'power3.out' })
          .to(j, { bend: d * 9, twist: -d * 4, squash: -0.1, hatLift: 7, duration: 0.16 }, '<')
          .to(p, { lift: 0, duration: 0.24, ease: 'power2.in' })
          .to(j, { squash: 0.16, hatLift: 0, duration: 0.24 }, '<')
          .add(() => emit('land'));
      }
      tl.set(j, { expression: 'wink' })
        .to(p, { sway: 0, duration: 0.42, ease: 'back.out' })
        .to(j, { squash: 0, twist: 0, bend: 0, duration: 0.6, ease: 'elastic.out(1,.5)' }, '<')
        .set(j, { expression: 'normal' })
        .to(track, { progress: 1, duration: 2.12, ease: 'none' }, 0);
      break;
    }
    case 'meltdown': {
      const j = track.jelly;
      tl.set(j, { expression: 'shock' })
        .to(j, { twist: 4, wave: 0.1, duration: 0.075, yoyo: true, repeat: 3 })
        .to(j, { melt: 1, duration: 0.45, ease: 'power3.in' })
        .set(track, { bubbles: 0 })
        .to(track, { bubbles: 0.5, duration: 0.5, ease: 'none' })
        .to(j, { bend: 4, duration: 0.25, repeat: 1, yoyo: true }, '<')
        .set(track, { bubbles: -1 })
        .set(j, { expression: 'happy' })
        .add(() => emit('jump'))
        .to(j, { melt: 0, squash: -0.13, hatLift: 19, duration: 0.27, ease: 'power3.out' })
        .to(p, { lift: 52, duration: 0.27, ease: 'power2.out' }, '<')
        .to(p, { lift: 0, duration: 0.29, ease: 'power2.in' })
        .add(() => emit('land'))
        .to(j, { squash: 0.22, wave: 0.12, twist: 3, duration: 0.09 })
        .to(j, { hatLift: 0, duration: 0.43, ease: 'bounce.out' }, '<')
        .to(j, { squash: 0, wave: 0, twist: 0, duration: 0.5, ease: 'elastic.out(1,.42)' }, '-=.34')
        .set(j, { expression: 'wink' })
        .to(track, { progress: 1, duration: 0.34 })
        .set(j, { expression: 'normal' });
      break;
    }
    case 'prism':
    case 'grove':
    case 'eclipse': {
      const orbit = id === 'eclipse';
      const height = orbit ? 62 : id === 'grove' ? 46 : 30;
      for (let step = 0; step < 3; step++) {
        const side = step === 1 ? -1 : 1;
        tl.to(p, {
          sway: id === 'grove' ? 0 : side * 24,
          lift: height + step * 8,
          duration: 0.42,
          ease: 'sine.out',
        })
          .to(
            p.body,
            { rotation: r0 + (orbit ? Math.PI * 2 * (step + 1) : side * 0.45), duration: 0.42 },
            '<',
          )
          .add(() => {
            emit('magic', step);
          })
          .to(p, { lift: 0, sway: 0, duration: 0.34, ease: 'sine.in' });
        if (!orbit) tl.to(p.body, { rotation: r0, duration: 0.34 }, '<');
      }
      break;
    }
    case 'wiggle':
      for (let i = 0; i < 8; i++) {
        const d = i % 2 ? -1 : 1;
        tl.to(p, { sway: 16 * d, lift: 14, duration: 0.16, ease: 'sine.inOut' })
          .to(p.body, { rotation: r0 + 0.35 * d, duration: 0.16, ease: 'sine.inOut' }, '<')
          .to(p, { lift: 0, duration: 0.12, ease: 'power2.in' });
      }
      tl.to(p, { sway: 0, duration: 0.15 }).to(p.body, { rotation: r0, duration: 0.15 }, '<');
      break;
    case 'jelly':
      for (let i = 0; i < 6; i++) {
        tl.to(p.body.scale, { x: 1.45, y: 0.6, duration: 0.14, ease: 'power2.out' })
          .to(p.body.scale, { x: 0.7, y: 1.4, duration: 0.14, ease: 'power2.inOut' })
          .to(p, { lift: 30, duration: 0.14, ease: 'power2.out' }, '<')
          .to(p, { lift: 0, duration: 0.16, ease: 'bounce.out' });
      }
      tl.to(p.body.scale, { x: 1, y: 1, duration: 0.5, ease: 'elastic.out(1.4, 0.3)' });
      break;
    case 'flip':
      for (let i = 0; i < 3; i++) {
        tl.to(p.body.scale, { x: 1.25, y: 0.75, duration: 0.1 })
          .to(p, { lift: 120, duration: 0.3, ease: 'power2.out' })
          .to(p.body.scale, { x: 0.9, y: 1.1, duration: 0.1 }, '<')
          .to(p.body, { rotation: `-=${Math.PI * 2}`, duration: 0.55, ease: 'power1.inOut' }, '<')
          .to(p, { lift: 0, duration: 0.25, ease: 'power2.in' }, '-=0.25')
          .add(() => {
            emit('land');
          });
      }
      break;
    case 'disco': {
      for (let i = 0; i < 10; i++) {
        const d = i % 2 ? -1 : 1;
        tl.to(p, { sway: 12 * d, lift: 18, duration: 0.15, ease: 'power1.out' })
          .to(p.body, { rotation: r0 + 0.25 * d, duration: 0.15 }, '<')
          .add(() => {
            emit('disco', i);
          })
          .to(p, { lift: 0, duration: 0.12 });
      }
      tl.to(p, { sway: 0, duration: 0.1 }).to(p.body, { rotation: r0, duration: 0.1 }, '<');
      break;
    }
    case 'tornado': {
      tl.to(p, { lift: 90, duration: 1.4, ease: 'power2.inOut' })
        .to(
          p.body,
          {
            rotation: r0 + Math.PI * 12,
            duration: 1.8,
            ease: 'power2.inOut',
            onUpdate: () => {
              emit('spin');
            },
          },
          '<',
        )
        .to(p.body.scale, { x: 0.7, y: 1.3, duration: 0.9, yoyo: true, repeat: 1 }, '<')
        .to(p, { lift: 0, duration: 0.35, ease: 'bounce.out' })
        .add(() => {
          emit('slam');
        })
        .set(p.body, { rotation: r0 });
      break;
    }
    case 'rocket': {
      tl.to(p.body.scale, { x: 1.3, y: 0.65, duration: 0.35, ease: 'power2.in' })
        .to(p, { sway: 2, duration: 0.03, yoyo: true, repeat: 7 }, '<')
        .add(() => {
          emit('jump');
        })
        .to(p.body.scale, { x: 0.75, y: 1.35, duration: 0.15 })
        .to(
          p,
          {
            lift: 260,
            duration: 0.7,
            ease: 'power3.out',
            onUpdate: () => {
              emit('fire');
            },
          },
          '<',
        )
        .add(() => emit('burst'))
        .to(p, { lift: 0, duration: 0.55, ease: 'bounce.out', delay: 0.15 })
        .to(p.body.scale, { x: 1, y: 1, duration: 0.4, ease: 'elastic.out(1.2, 0.4)' });
      break;
    }
    default:
      // Happy Hop: the original bounce and spin.
      tl.add(
        gsap
          .timeline({ repeat: 5 })
          .to(p, { lift: 60, duration: 0.25, ease: 'power2.out' })
          .to(p.body.scale, { x: 0.85, y: 1.2, duration: 0.25 }, '<')
          .to(p, { lift: 0, duration: 0.22, ease: 'bounce.out' })
          .to(p.body.scale, { x: 1.2, y: 0.85, duration: 0.1 })
          .to(p.body.scale, { x: 1, y: 1, duration: 0.1 }),
      );
      tl.to(p.body, { rotation: `+=${Math.PI * 4}`, duration: 1.2, ease: 'power2.inOut' }, 0.3);
  }

  return tl;
}
