import { gsap } from 'gsap';
import { danceArt } from './dance-art';
import { choreograph, jellyDance, danceState, danceTrack } from './dances';
import { jellySvg } from './jelly-svg';
import { rest } from './jelly';
import type { PawnSprite } from './board';

// Scale travel to the available viewport without changing timing, turns or poses.
export function previewDance(svg: SVGSVGElement, id: string, pawn?: PawnSprite) {
  const { tint: color, hat } = svg.dataset;
  const state = danceState(),
    track = danceTrack();
  const jelly = jellySvg(svg, color!, hat ?? 'classic');
  const body = svg.querySelector<SVGGElement>('[data-body]')!;
  // Keep the whole spinning silhouette inside the canvas, including evolved hats.
  const bounds = body.getBBox();
  const radius = Math.hypot(Math.max(-bounds.x, bounds.x + bounds.width), -bounds.y);
  const spins = ['classic', 'flip', 'tornado', 'eclipse'].includes(id);
  const width = spins
    ? Math.max(138, Math.ceil(radius * (id === 'tornado' ? 2.65 : 2.25)) + (id === 'eclipse' ? 30 : 0))
    : id === 'supernova'
      ? 178
      : id === 'awakening'
        ? 174
        : id === 'rocket' || id === 'jelly'
          ? 148
          : 132;
  const scale = 184 / width;
  const top =
    spins || id === 'supernova'
      ? 124 / scale + 18
      : 248 / scale - (id === 'blossoms' || id === 'awakening' ? 55 : 42);
  const effects = [danceArt(id, svg, color!, true, svg.dataset.skin)];
  if (pawn) effects.push(danceArt(id, pawn.slots, color!, true, svg.dataset.skin));
  const tl = choreograph(gsap.timeline({ paused: true }), id, state, track);
  const original = svg.getAttribute('viewBox')!;
  // The results card reserves space around the full-size avatar for travel and effects.
  const stage = svg.closest<HTMLElement>('.victory-stage');
  if (!stage) svg.setAttribute('viewBox', `${-width / 2} ${-top} ${width} ${248 / scale}`);
  // Spin tall outfits around their visual centre so hats stay inside narrow cards.
  const pivot = stage && spins ? Math.max(0, -bounds.y - bounds.height / 2) : 0;
  if (stage) {
    const pixelsPerUnit = svg.clientWidth / svg.viewBox.baseVal.width;
    const reach = -bounds.y * 1.4 + 34; // maximum stretch and jump
    stage.style.paddingTop = `${Math.max(0, reach * pixelsPerUnit - 160)}px`;
  }
  const saved = pawn && { scale: pawn.root.scale.x, x: pawn.root.x, y: pawn.root.y };
  if (pawn) {
    pawn.root.scale.set(scale);
    pawn.root.position.set(92, top * scale);
  }
  function render() {
    const { body: b } = state;
    const x = state.sway * 0.6 - pivot * Math.sin(b.rotation);
    const y = Math.min(state.lift * 0.48, 34) + pivot * (1 - Math.cos(b.rotation));
    const pose = jellyDance(id) ? { ...track.jelly } : rest;
    jelly(pose, y);
    body.setAttribute(
      'transform',
      `translate(${x} ${-y}) rotate(${(b.rotation * 180) / Math.PI}) scale(${b.scale.x} ${b.scale.y})`,
    );
    if (pawn) {
      pawn.applyJelly(pose);
      pawn.updateShadow(y);
      pawn.body.position.set(x, -y);
      pawn.body.rotation = b.rotation;
      pawn.body.scale.set(b.scale.x, b.scale.y);
    }
    for (const fx of effects) fx.render(track, tl.time());
  }
  tl.eventCallback('onUpdate', render);
  render();
  return {
    tl,
    seek(t: number) {
      tl.time(t, true);
      render();
    },
    destroy() {
      tl.kill();
      for (const fx of effects) fx.destroy();
      jelly(rest, 0);
      body.removeAttribute('transform');
      svg.setAttribute('viewBox', original);
      if (pawn && saved && !pawn.root.destroyed) {
        pawn.root.scale.set(saved.scale);
        pawn.root.position.set(saved.x, saved.y);
        pawn.applyJelly(rest);
        pawn.updateShadow(0);
        pawn.body.position.set(0);
        pawn.body.rotation = 0;
        pawn.body.scale.set(1);
      }
    },
  };
}

class VictoryPreview extends HTMLElement {
  static observedAttributes = ['hidden'];
  attributeChangedCallback() {
    if (this.hidden) this.stop();
    else if (this.isConnected) this.start?.();
  }
  private start?: () => void;
  private active?: ReturnType<typeof previewDance>;
  private events?: AbortController;
  connectedCallback() {
    queueMicrotask(() => {
      if (!this.isConnected || this.events) return;
      this.events = new AbortController();
      const options = { signal: this.events.signal };
      const reduced = matchMedia('(prefers-reduced-motion: reduce)');
      const tile = this.closest('.wd-tile');
      const play = () => {
        if (this.hidden || reduced.matches || this.active) return;
        const svg = this.querySelector('svg');
        if (!svg) return;
        this.active = previewDance(svg, this.dataset.dance!);
        const repeat = tile || this.closest('.ul-item') ? -1 : this.classList.contains('play') ? 1 : 2;
        this.active.tl
          .repeat(repeat)
          .eventCallback('onComplete', () => this.stop())
          .play();
      };
      const refresh = () => {
        if (reduced.matches) this.stop();
        else if (!tile || tile.matches('.on,:hover,:focus-visible')) play();
      };
      reduced.addEventListener('change', refresh, options);
      if (tile && !tile.classList.contains('on')) {
        tile.addEventListener('pointerenter', play, options);
        tile.addEventListener('focus', play, options);
        tile.addEventListener('pointerleave', () => this.stop(), options);
        tile.addEventListener('blur', () => this.stop(), options);
      }
      this.start = refresh;
      refresh();
    });
  }
  private stop() {
    this.active?.destroy();
    this.active = undefined;
  }
  disconnectedCallback() {
    this.events?.abort();
    this.events = undefined;
    this.start = undefined;
    this.stop();
  }
}
if (!customElements.get('victory-preview')) customElements.define('victory-preview', VictoryPreview);
