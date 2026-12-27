// Tiny particle system for dust puffs, sparkles, flames and confetti.
import { Container, Graphics } from 'pixi.js';

export interface ParticleSpec {
  x: number; y: number; vx: number; vy: number;
  size: number; color: number; life: number; gravity: number;
  shape: 'circle' | 'rect' | 'star' | 'heart' | 'paw' | 'cloud';
  spin?: number; opacity?: number;
  /** Fraction of velocity lost per second. */
  drag?: number;
}

interface Live extends ParticleSpec { g: Graphics; age: number }



export class Particles {
  constructor(private readonly limit = 600) {}

  clear() {
    for (const p of this.live) p.g.destroy();
    this.live.length = 0;
  }

  layer = new Container();
  private live: Live[] = [];

  spawn(p: ParticleSpec) {
    if (this.live.length >= this.limit) {
      const old = this.live.shift()!;
      old.g.destroy();
    }
    const g = new Graphics();
    const r = p.size / 2;
    if (p.shape === 'paw') {
      g.ellipse(0, r*.35, r*.65, r*.55).fill(p.color);
      for (const side of [-1, 0, 1]) g.circle(side*r*.65, side ? -r*.35 : -r*.75, r*.22).fill(p.color);
    } else if (p.shape === 'cloud') {
      g.ellipse(0, 0, r, r*.42).fill(p.color).circle(0, -r*.3, r*.5).fill(p.color);
    } else if (p.shape === 'heart') {
      g.moveTo(0,r).bezierCurveTo(-2*r,-r*.4,-r*.65,-r*1.6,0,-r*.7)
        .bezierCurveTo(r*.65,-r*1.6,2*r,-r*.4,0,r).fill(p.color);
    } else if (p.shape === 'circle') g.circle(0, 0, p.size / 2).fill(p.color);
    else if (p.shape === 'rect') g.rect(-p.size / 2, -p.size / 4, p.size, p.size / 2).fill(p.color);
    else g.star(0, 0, 5, p.size / 2, p.size / 4).fill(p.color);
    g.position.set(p.x, p.y);
    g.rotation = ['heart', 'paw', 'cloud'].includes(p.shape) ? 0 : Math.random() * Math.PI;
    this.layer.addChild(g);
    this.live.push({ ...p, g, age: 0 });
  }

  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.age += dt;
      if (p.age >= p.life) {
        p.g.destroy();
        this.live.splice(i, 1);
        continue;
      }
      if (p.drag) {
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k;
        p.vy *= k;
      }
      p.vy += p.gravity * dt;
      p.g.x += p.vx * dt;
      p.g.y += p.vy * dt;
      if (p.spin) p.g.rotation += p.spin * dt;
      const t = p.age / p.life;
      p.g.alpha = (p.opacity ?? 1) * Math.min(1, (1 - t) / 0.4);
      if (p.shape !== 'rect') p.g.scale.set(1 - t * 0.5);
      if (p.shape === 'rect') p.g.scale.y = Math.cos(p.age * 10 + p.vx);
    }
  }
}
