import { Rectangle, Sprite, Texture, type Container } from 'pixi.js';
import { sockets, type Layer } from './rig';

export interface Sheet {
  url: string;
  slot: Layer;
  socket: keyof typeof sockets;
  width: number;
  height: number;
  fps: number;
  frames?: number[][];
}

const cache = new Map<string, Promise<HTMLImageElement>>();
function load(url: string) {
  let pending = cache.get(url);
  if (!pending) {
    const img = new Image();
    img.src = url;
    pending = img
      .decode()
      .then(() => img)
      .catch((err) => {
        cache.delete(url);
        throw err;
      });
    cache.set(url, pending);
  }
  return pending;
}

// A missing sheet leaves the underlying vector layers intact.
export function playback(sheet: Sheet, slots: Record<Layer, Container> | SVGSVGElement) {
  let closed = false,
    time = -1,
    last = -1;
  let render: (seconds: number) => void = () => {};
  let release = () => {};
  const [cx, cy] = sockets[sheet.socket];
  const { width, height } = sheet;
  const ready = load(sheet.url)
    .then((img) => {
      if (closed) return false;
      const frames = sheet.frames ?? [[0, 0, img.naturalWidth, img.naturalHeight]];
      if (
        ![width, height, sheet.fps].every((n) => Number.isFinite(n) && n > 0) ||
        !frames.length ||
        frames.some(
          ([x, y, w, h]) =>
            !(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= img.naturalWidth && y + h <= img.naturalHeight),
        )
      )
        return false;
      let show: (index: number) => void;
      if (slots instanceof SVGSVGElement) {
        const ns = 'http://www.w3.org/2000/svg';
        const view = document.createElementNS(ns, 'svg');
        const image = document.createElementNS(ns, 'image');
        image.setAttribute('href', sheet.url);
        image.setAttribute('width', String(img.naturalWidth));
        image.setAttribute('height', String(img.naturalHeight));
        view.append(image);
        view.setAttribute('overflow', 'hidden');
        view.setAttribute('preserveAspectRatio', 'none');
        for (const [k, v] of Object.entries({ width, height, x: cx - width / 2, y: cy - height / 2 }))
          view.setAttribute(k, String(v));
        slots.querySelector('[data-slot="' + sheet.slot + '"]')!.append(view);
        show = (i) => {
          view.style.display = i < 0 ? 'none' : '';
          if (i >= 0) view.setAttribute('viewBox', frames[i].join(' '));
        };
        release = () => view.remove();
      } else {
        if (slots[sheet.slot].destroyed) return false;
        const source = Texture.from(img).source;
        const textures = frames.map(
          ([x, y, w, h]) => new Texture({ source, frame: new Rectangle(x, y, w, h) }),
        );
        const sprite = slots[sheet.slot].addChild(new Sprite(textures[0]));
        sprite.anchor.set(0.5);
        sprite.position.set(cx, cy);
        show = (i) => {
          sprite.visible = i >= 0;
          if (i >= 0) {
            sprite.texture = textures[i];
            sprite.setSize(width, height);
          }
        };
        // A replay seek can dispose the pawn before its owner stops the track.
        sprite.once('destroyed', () => {
          closed = true;
          textures.forEach((t) => t.destroy(false));
        });
        release = () => sprite.destroy();
      }
      last = -2;
      render = (t) => {
        const index = t < 0 ? -1 : Math.floor(t * sheet.fps) % frames.length;
        if (index !== last) {
          show(index);
          last = index;
        }
      };
      render(time);
      return true;
    })
    .catch(() => {
      return false; // Keep vector art when an optional image is unavailable.
    });
  return {
    ready,
    seek(t: number) {
      if (closed || !Number.isFinite(t)) return;
      time = t;
      render(t);
    },
    destroy() {
      if (closed) return;
      closed = true;
      release();
    },
  };
}
