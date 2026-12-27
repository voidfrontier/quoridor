// GM easter egg door: tap the version label on the menu 7 times quickly to open a popup
// where the game master types the secret (or turns GM off again).

import './gm.css';
import { mountControl } from './broadcast';
import { guessLimiter } from '../shared/gm';
import { activateGm, deactivateGm, isGm } from './progress';
import { confetti } from './wardrobe';
import { el, toast } from './ui';
import { sfx } from './audio';

const limiter = guessLimiter();

/** Little wobble on the label from the 4th tap, so the GM knows the count is running. */
export function wiggle(label: HTMLElement) {
  label.classList.remove('gm-wiggle');
  void label.offsetWidth; // restart the animation
  label.classList.add('gm-wiggle');
}

export function openGmDoor() {
  if (document.querySelector('.gm-door')) return;
  // A slow first tap may already have opened What's New: the door replaces it.
  document.querySelector<HTMLElement>('.overlay.wn [data-act=close]')?.click();
  const on = isGm();
  const node = el(`<div class="overlay gm-door" style="position:fixed">
      <div class="card">
        <div class="gm-crown">👑</div>
        ${on
          ? ''
          : `<h2>Secret door</h2>
             <form class="gm-form"><input class="text" name="key" type="password" autocomplete="off"
               autocapitalize="off" spellcheck="false" maxlength="200" placeholder="Secret key" aria-label="Secret key" />
             <div class="gm-msg muted" aria-live="polite"></div>
             <button class="btn green" type="submit">Unlock</button></form>`}
        <button class="btn ghost" data-act="close" style="margin-top:10px">Close</button>
      </div></div>`);
  const dispose = on ? mountControl(node.querySelector('.card')!) : null;
  const close = () => { dispose?.(); node.remove(); };
  node.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === node || t.closest('[data-act=close]')) close();
    if (t.closest('[data-act=off]')) { deactivateGm(); close(); toast('GM mode off'); }
  });
  const form = node.querySelector<HTMLFormElement>('.gm-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = form.querySelector<HTMLInputElement>('input')!;
    const msg = form.querySelector<HTMLElement>('.gm-msg')!;
    const wait = limiter.wait(Date.now());
    if (wait) { msg.textContent = `Too many tries. Wait ${Math.ceil(wait / 1000)}s.`; return; }
    if (await activateGm(input.value)) {
      limiter.reset();
      const card = node.querySelector<HTMLElement>('.card')!;
      card.innerHTML = '<div class="gm-crown big">👑</div><h2>Welcome, Game Master</h2><p class="muted">Everything is unlocked.</p>';
      confetti(card, 48);
      sfx.confettiPop();
      window.setTimeout(() => { if (node.isConnected) { close(); openGmDoor(); } }, 1200);
      return;
    }
    limiter.miss(Date.now());
    input.value = '';
    msg.textContent = 'Nope 🙃';
    node.querySelector('.card')!.classList.remove('gm-shake');
    void node.querySelector<HTMLElement>('.card')!.offsetWidth;
    node.querySelector('.card')!.classList.add('gm-shake');
  });
  document.body.appendChild(node);
  node.querySelector<HTMLInputElement>('input')?.focus();
}
