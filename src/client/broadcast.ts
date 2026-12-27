import './broadcast.css';
import {
  ArrowRight, ChevronDown, ChevronUp, CircleCheck, Crown, Gamepad2, Heart, Megaphone,
  PartyPopper, TriangleAlert, Trophy, Wrench, X, createElement,
} from 'lucide';
import { active, durations, presets, type Bulletin, type Channel } from '../shared/broadcast';
import { onPresence, postBroadcast } from './presence';
import { gmProof } from './progress';
import { el, esc } from './ui';

const categoryIcons = {
  hunt: Crown, play: Gamepad2, challenge: Trophy, event: PartyPopper,
  maintenance: Wrench, notice: TriangleAlert, back: CircleCheck, thanks: Heart,
} satisfies Record<keyof typeof presets, typeof Crown>;

function icon(shape: typeof Crown, size = 18) {
  return createElement(shape, { width: size, height: size, 'stroke-width': 2.4, 'aria-hidden': 'true' });
}

const channels: Channel[] = ['marquee', 'official'];
const dismissed = new Map<Channel, string>();

export function autoHunt() {
  try { return localStorage.getItem('qp.autoHunt') !== 'off'; } catch { return true; }
}

function banner(channel: Channel, value: string, dismiss?: () => void) {
  const node = el('<div class="gm-banner"></div>');
  if (channel === 'marquee') {
    node.classList.add('gm-ticker');
    node.innerHTML = '<strong>GM</strong><div><span dir="auto"></span></div>';
    node.querySelector('strong')!.prepend(icon(Crown));
    const line = node.querySelector('span')!;
    line.textContent = value;
    requestAnimationFrame(() => {
      const overflow = line.scrollWidth - line.parentElement!.clientWidth;
      if (overflow > 0) {
        line.style.setProperty('--travel', -overflow + 'px');
        line.style.animationDuration = Math.max(5, overflow / 32) + 's';
        line.classList.add('moving');
      }
    });
  } else {
    const key = value as keyof typeof presets;
    const [title, detail, color] = presets[key];
    node.style.background = color;
    node.classList.add('gm-official');
    node.innerHTML = `<span></span><div><small>OFFICIAL ANNOUNCEMENT</small>
      <strong>${title}</strong><div class="gm-detail">${detail}</div></div>`;
    node.querySelector('span')!.append(icon(categoryIcons[key], 24));
    if (dismiss) {
      if (['hunt', 'play', 'challenge'].includes(value)) {
        node.querySelector('.gm-detail')!.append(el('<button class="gm-join" data-act="quick">Quick Match</button>'));
        node.querySelector('.gm-join')!.append(icon(ArrowRight, 16));
      }
      const toggle = el('<button class="gm-expand" aria-expanded="true"></button>');
      toggle.append(icon(ChevronUp));
      const fold = (closed: boolean) => {
        node.classList.toggle('folded', closed);
        toggle.setAttribute('aria-expanded', String(!closed));
        toggle.replaceChildren(icon(closed ? ChevronDown : ChevronUp));
      };
      toggle.setAttribute('aria-label', 'Toggle announcement details');
      const timer = matchMedia('(max-width: 600px)').matches ? setTimeout(() => fold(true), 7000) : 0;
      toggle.onclick = () => { clearTimeout(timer); fold(!node.classList.contains('folded')); };
      node.append(toggle);
    }
  }
  if (dismiss) {
    const close = el(`<button aria-label="Dismiss ${channel}"></button>`);
    close.append(icon(X));
    close.onclick = dismiss;
    node.append(close);
  }
  return node;
}

export function mountBulletin(menu: HTMLElement) {
  const slot = el('<div class="gm-slot" aria-live="polite"></div>');
  menu.querySelector('.card')!.before(slot);
  const quick = menu.querySelector('[data-act=quick]')!;
  const hint = el('<small>GM Hunt · Kingslayer +500 XP</small>');
  hint.prepend(icon(Crown, 16));
  let timer = 0;
  const off = onPresence(c => {
    function render() {
      clearTimeout(timer);
      const b = active(c?.bulletin ?? {}, Date.now());
      if (b.huntUntil) quick.append(hint); else hint.remove();
      quick.classList.toggle('gm-hunt', !!b.huntUntil);
      slot.replaceChildren();
      for (const channel of channels) {
        const item = b[channel];
        if (!item || dismissed.get(channel) === item.id) continue;
        if (channel === 'official' && (!Object.hasOwn(presets, item.value) || (item.value === 'hunt' && !b.huntUntil))) continue;
        slot.append(banner(channel, item.value, () => { dismissed.set(channel, item.id); render(); }));
      }
      const end = Math.min(b.huntUntil ?? Infinity, b.marquee?.expiresAt ?? Infinity, b.official?.expiresAt ?? Infinity);
      if (Number.isFinite(end)) timer = window.setTimeout(render, Math.max(0, end - Date.now()));
    }
    render();
  });
  return () => { clearTimeout(timer); off(); };
}

export function mountControl(card: HTMLElement) {
  card.classList.add('gm-control');
  card.innerHTML = `<button data-act="close" aria-label="Close"></button>
    <h2>GM Control Panel</h2>
    <label class="gm-auto">Auto GM Hunt <input type="checkbox"></label>
    <div class="gm-tabs"><button>Marquee</button><button>Official</button></div>
    <div class="gm-custom"><textarea class="text" maxlength="120" aria-label="Custom message" placeholder="Write a message…" rows="2"></textarea>
    <small>0 / 120</small></div>
    <select class="text" aria-label="Official preset">${Object.entries(presets).map(([key,[title]]) =>
      `<option value="${key}">${title}</option>`).join('')}</select>
    <div class="gm-preview"></div>
    <label>Duration <select class="text">${durations.map(n => `<option value="${n}" ${n === 15 ? 'selected' : ''}>${n} minutes</option>`).join('')}</select></label>
    <div class="gm-actions"><button class="btn blue">Preview</button><button class="btn">Publish</button></div>
    <div role="status"></div><div class="gm-running"></div>
    <button class="btn small ghost" data-act="off">Turn off GM</button>`;
  card.querySelector('[data-act=close]')!.append(icon(X));
  card.querySelector('h2')!.prepend(icon(Crown, 24));
  card.querySelector('.gm-tabs button')!.prepend(icon(Crown));
  card.querySelector('.gm-tabs button:last-child')!.prepend(icon(Megaphone));
  const auto = card.querySelector('input')!;
  auto.checked = autoHunt();
  const status = card.querySelector('[role=status]')!;
  auto.onchange = () => {
    try { localStorage.setItem('qp.autoHunt', auto.checked ? 'on' : 'off'); }
    catch { auto.checked = autoHunt(); status.textContent = 'Could not save preference.'; }
  };
  const [preset, duration] = card.querySelectorAll('select');
  const custom = card.querySelector<HTMLElement>('.gm-custom')!;
  const text = card.querySelector('textarea')!;
  const preview = card.querySelector('.gm-preview')!;
  const running = card.querySelector('.gm-running')!;
  const tabs = card.querySelectorAll<HTMLButtonElement>('.gm-tabs button');
  const [show, publish] = card.querySelectorAll<HTMLButtonElement>('.gm-actions button');
  let channel: Channel = 'marquee';
  let current: Bulletin = {};
  let busy = false;
  const value = () => channel === 'marquee' ? text.value.trim() : preset.value;
  function display() {
    preview.replaceChildren();
    if (value()) preview.append(banner(channel, value()));
    else status.textContent = 'Write a message first.';
    if (channel === 'official' && value() === 'hunt') preview.append('Shown only while a GM queues for 1v1.');
  }
  function select(next: Channel) {
    channel = next;
    tabs.forEach((tab,i) => tab.setAttribute('aria-pressed', String(channels[i] === channel)));
    custom.hidden = channel !== 'marquee';
    preset.hidden = !custom.hidden;
    status.textContent = '';
    preview.replaceChildren();
    if (custom.hidden) display();
  }
  tabs.forEach((tab,i) => { tab.onclick = () => select(channels[i]); });
  select(channel);
  preset.onchange = display;
  text.oninput = () => {
    custom.querySelector('small')!.textContent = text.value.length + ' / 120';
    preview.replaceChildren();
  };
  show.onclick = display;
  async function send(target: Channel, stop?: string) {
    if (busy) return;
    if (!stop && !value()) { display(); return; }
    busy = publish.disabled = true;
    status.textContent = 'Saving…';
    try {
      await postBroadcast(gmProof(), { channel: target, stop, value: value(), minutes: Number(duration.value) });
      status.textContent = stop ? 'Stopped.' : 'Published.';
    } catch { status.textContent = 'Could not save. Check your connection and GM access.'; }
    finally { busy = publish.disabled = false; }
  }
  publish.onclick = () => void send(channel);
  function tick() {
    const now = Date.now();
    const b = active(current, now);
    for (const key of channels) {
      const item = b[key];
      let row = running.querySelector<HTMLElement>('.' + key);
      if (!item) { row?.remove(); continue; }
      if (!row || row.dataset.id !== item.id) {
        row?.remove();
        const label = key === 'marquee' ? 'Marquee' : (presets[item.value as keyof typeof presets]?.[0] ?? 'Official');
        row = el(`<div class="${key}"><strong>${esc(label)}</strong><time></time><button>Stop</button></div>`);
        row.querySelector('strong')!.prepend(icon(key === 'marquee' ? Crown : Megaphone, 16));
        row.dataset.id = item.id;
        row.querySelector('button')!.onclick = () => void send(key, item.id);
        running.append(row);
      }
      const left = Math.ceil((item.expiresAt - now) / 1000);
      row.querySelector('time')!.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    }
  }
  const off = onPresence(c => { current = c?.bulletin ?? {}; tick(); });
  const interval = window.setInterval(tick, 1000);
  return () => { off(); clearInterval(interval); };
}
