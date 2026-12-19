// Everything that makes the web app feel like a phone game:
// service worker updates, the install prompt, keeping the screen awake during a game,
// pausing sound in the background, and the phone Back button.

import { displayMode, track } from './analytics';
import { setAudioPaused } from './audio';
import { el } from './ui';
import './pwa.css';

const app = document.getElementById('app')!;
const inGame = () => !!app.querySelector('.game');
const onMainMenu = () => !!app.querySelector('.logo');

export function initPwa() {
  document.documentElement.classList.toggle('standalone', displayMode() === 'standalone');
  initServiceWorker();
  initInstall();
  initWakeLock();
  initAudioLifecycle();
  initBackButton();
  // iOS Safari ignores user-scalable=no, so block pinch zoom there directly.
  document.addEventListener('gesturestart', (e) => e.preventDefault());
}

// ------------------------------------------------------------ service worker

const UPDATE_CHECK_MS = 30 * 60 * 1000;
let waiting: ServiceWorker | null = null;
let updatePill: HTMLElement | null = null;

function initServiceWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  const sw = navigator.serviceWorker;
  // Only reload for an update, not when the very first worker takes control.
  let reloading = false;
  const hadController = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });

  window.addEventListener('load', () => {
    sw.register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        const watch = (w: ServiceWorker | null) => {
          if (!w) return;
          const check = () => {
            if (w.state === 'installed' && sw.controller) onUpdateReady(w);
          };
          w.addEventListener('statechange', check);
          check();
        };
        watch(reg.waiting);
        reg.addEventListener('updatefound', () => watch(reg.installing));
        // Installed apps can stay open for days, so look for new releases now and then.
        const check = () => {
          reg.update().catch(() => {});
        };
        setInterval(check, UPDATE_CHECK_MS);
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) check();
        });
      })
      .catch(() => {
        /* no offline support, the game still works */
      });
  });

  // Apply a pending update when it can't interrupt anyone: the app went to the
  // background, or a game just ended and we're back on a menu.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) applyUpdateIfSafe();
  });
  new MutationObserver(() => {
    if (waiting) showUpdatePill();
  }).observe(app, { childList: true });
}

function onUpdateReady(w: ServiceWorker) {
  waiting = w;
  showUpdatePill();
}

function applyUpdateIfSafe() {
  if (waiting && !inGame()) applyUpdate();
}

function applyUpdate() {
  if (!waiting) return;
  track('app_updated');
  waiting.postMessage('qp:skip-waiting');
  waiting = null;
}

function showUpdatePill() {
  if (inGame()) {
    updatePill?.remove();
    updatePill = null;
    return;
  }
  if (updatePill?.isConnected) return;
  updatePill = el(
    `<button class="update-pill" type="button">✨ New version ready · <b>Tap to update</b></button>`,
  );
  updatePill.addEventListener('click', () => {
    updatePill?.remove();
    applyUpdate();
  });
  document.body.appendChild(updatePill);
}

// ------------------------------------------------------------ install prompt

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'qp.install.dismissed';
let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function isIos() {
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function canInstall() {
  if (displayMode() === 'standalone') return false;
  return !!deferred || isIos();
}

function dismissed() {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    listeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    track('app_installed');
    listeners.forEach((f) => f());
  });
}

/**
 * Adds an "Install the app" chip to the menu when the browser allows installing.
 * Call the returned function when the menu goes away, or the menu stays in memory.
 */
export function mountInstallChip(parent: HTMLElement): () => void {
  const chip = el(`
    <div class="install-chip" hidden>
      <button class="install-go" type="button"><span class="emoji">📲</span> Install the app for full-screen play</button>
      <button class="install-x" type="button" aria-label="Hide">✕</button>
    </div>`);
  const sync = () => {
    chip.hidden = !canInstall() || dismissed();
  };
  chip.querySelector('.install-go')!.addEventListener('click', () => {
    void install();
  });
  chip.querySelector('.install-x')!.addEventListener('click', () => {
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* private mode */
    }
    sync();
  });
  parent.appendChild(chip);
  listeners.add(sync);
  sync();
  return () => { listeners.delete(sync); };
}

async function install() {
  if (deferred) {
    const e = deferred;
    deferred = null;
    await e.prompt();
    const { outcome } = await e.userChoice;
    track('app_install_prompted', { outcome });
    listeners.forEach((f) => f());
    return;
  }
  track('app_install_prompted', { outcome: 'ios_help' });
  const m = el(`
    <div class="overlay install-help" style="position:fixed" role="dialog" aria-modal="true">
      <div class="card">
        <h2>📲 Add to Home Screen</h2>
        <ol class="howto">
          <li>Tap the <b>Share</b> button <span class="ios-share" aria-hidden="true">⬆︎</span> in Safari.</li>
          <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
          <li>Open <b>Quoridor</b> from your home screen. It plays full screen and works offline vs the bot.</li>
        </ol>
        <button class="btn" data-act="close" style="margin-top:14px">Got it</button>
      </div>
    </div>`);
  m.addEventListener('click', (e) => {
    if (e.target === m || (e.target as HTMLElement).closest('[data-act=close]')) m.remove();
  });
  document.body.appendChild(m);
}

// ------------------------------------------------------------ screen wake lock

let lock: WakeLockSentinel | null = null;
let wantLock = false;

function initWakeLock() {
  if (!('wakeLock' in navigator)) return;
  const sync = () => {
    const want = inGame();
    if (want === wantLock) return;
    wantLock = want;
    if (want) void acquire();
    else {
      void lock?.release().catch(() => {});
      lock = null;
    }
  };
  new MutationObserver(sync).observe(app, { childList: true });
  // The browser drops the lock whenever the page is hidden.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && wantLock) void acquire();
  });
  sync();
}

async function acquire() {
  if (lock && !lock.released) return;
  try {
    lock = await navigator.wakeLock.request('screen');
  } catch {
    /* low battery mode or not allowed: the screen may dim, that's all */
  }
}

// ------------------------------------------------------------ sound

function initAudioLifecycle() {
  document.addEventListener('visibilitychange', () => setAudioPaused(document.hidden));
  window.addEventListener('pagehide', () => setAudioPaused(true));
  window.addEventListener('pageshow', () => {
    if (!document.hidden) setAudioPaused(false);
  });
  // iOS can leave sound "interrupted" after a call or Siri; any tap brings it back.
  window.addEventListener(
    'pointerdown',
    () => {
      if (!document.hidden) setAudioPaused(false);
    },
    { passive: true },
  );
}

// ------------------------------------------------------------ Back button

// On Android the Back button (or swipe) would leave the app, even mid-game.
// Keep one history entry in hand while away from the main menu, and turn Back
// into the on-screen back action instead.
function initBackButton() {
  let ignorePop = false;
  const armed = () => (history.state as { qpBack?: boolean } | null)?.qpBack === true;
  const sync = () => {
    const needed = !!document.querySelector('.replay-page') || !onMainMenu() || !!document.querySelector('body > .overlay');
    if (needed && !armed()) history.pushState({ qpBack: true }, '', location.href);
    // Back on the main menu after using on-screen buttons: drop our entry so one
    // press of Back leaves the app as usual.
    if (!needed && armed() && !ignorePop) {
      ignorePop = true;
      history.back();
    }
  };
  window.addEventListener('popstate', () => {
    if (ignorePop) {
      ignorePop = false;
      return;
    }
    const replay = document.querySelector<HTMLElement>('.replay-page:not([hidden])');
    if (replay) {
      replay.dispatchEvent(new Event('replay-back'));
      return;
    }
    const modal = document.querySelector<HTMLElement>('body > .overlay');
    if (modal) {
      const close = modal.querySelector<HTMLElement>('[data-act=close]');
      if (close) close.click();
      else modal.remove();
    } else {
      // In a game: close the "Leave?" card if it's open, otherwise open it.
      const target =
        app.querySelector<HTMLElement>('.game [data-act=stay]') ??
        app.querySelector<HTMLElement>('.game [data-act=menu]') ??
        app.querySelector<HTMLElement>('[data-act=back], [data-act=cancel]');
      target?.click();
    }
    // Chrome skips history entries added without a tap, so re-arm on the next tap
    // instead of right here.
  });
  // Screen changes come from taps, but not when Back itself changed the screen.
  const later = () =>
    setTimeout(() => {
      if (navigator.userActivation?.isActive ?? true) sync();
    }, 0);
  window.addEventListener('pointerdown', sync, { capture: true, passive: true });
  window.addEventListener('keydown', sync, { capture: true });
  new MutationObserver(later).observe(app, { childList: true });
  new MutationObserver(later).observe(document.body, { childList: true });
}
