import { refreshJourney } from './progress';
import { decodePortrait, type CommunityEntry } from '../shared/community';
import { avatarPortrait } from './avatar-portrait';
import { track } from './analytics';
import { communityRecording, supported, type Recording } from './recordings';
import { publicShareButton } from './replay-pages';
import { duration } from './replay-model';
import { el, esc, toast } from './ui';

export async function fetchCommunityRecording(id: string): Promise<Recording> {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error();
  const response = await fetch('/api/community/' + id);
  if (!response.ok) throw Error();
  const { portraits, ...replay } = await response.json();
  if (!supported(replay)) throw Error();
  return { ...communityRecording(replay, portraits), publicId: id };
}

type Access = Pick<Recording, 'code' | 'publishKey'>;
type Publication = Required<Access> & { expires: number; started: number };
const prefix = 'party.published.';
function publications(): Publication[] {
  try {
    const active: Publication[] = [];
    for (const k of Object.keys(localStorage).filter((k) => k.startsWith(prefix))) {
      const p: Publication = JSON.parse(localStorage.getItem(k)!);
      if (p.expires > Date.now()) active.push(p);
      else localStorage.removeItem(k);
    }
    return active;
  } catch {
    return [];
  }
}

export function publicationButton(item: Partial<Recording>, refresh?: () => void) {
  const { code, publishKey } = item;
  if (!code || !publishKey || (item.expires && item.expires <= Date.now())) return;
  const storage = prefix + code;
  const button = el<HTMLButtonElement>('<button class="btn small blue"></button>');
  const mine = () => publications().some((p) => p.code === code && p.publishKey === publishKey);
  const update = () => {
    button.textContent = mine() ? 'Unpublish' : 'Publish replay';
  };
  update();
  button.onclick = async () => {
    const remove = mine();
    if (
      !confirm(
        remove
          ? 'Remove this replay from Community Replays? Community links will stop working. Private copies stay active.'
          : 'Publish player nicknames, equipped outfits and effects, moves and reactions for up to 30 days after the match? Confirm the players agree. Use this browser to unpublish. Clearing site data removes your controls.',
      )
    )
      return;
    button.disabled = true;
    try {
      const publication = {
        code,
        publishKey,
        started: item.replay?.started ?? Date.now(),
        expires: item.expires ?? Date.now() + 30 * 86400000,
      };
      // Keep revocation possible even if the response is lost or the device copy is evicted.
      if (!remove) localStorage.setItem(storage, JSON.stringify(publication));
      const res = await fetch('/api/community/' + code, {
        method: remove ? 'DELETE' : 'PUT',
        headers: { Authorization: 'Bearer ' + publishKey },
        body:
          !remove && item.replay && item.expires
            ? JSON.stringify({
                replay: item.replay,
                proof: item.proof,
                expires: item.expires,
                includePortraits: true,
                includeOutfits: true,
              })
            : undefined,
      });
      if (res.status === 404 || (!remove && [400, 409, 413, 429].includes(res.status))) {
        localStorage.removeItem(storage);
        toast(
          res.status === 429
            ? 'Too many publications. Try again later.'
            : res.status === 409
              ? 'Already published by another player.'
              : remove
                ? 'No active publication.'
                : 'Replay unavailable or expired. Try again shortly.',
        );
      } else if (!res.ok) throw Error();
      else if (remove) {
        localStorage.removeItem(storage);
        toast('Removed from Community Replays.');
      } else {
        publication.expires = (await res.json()).expires;
        localStorage.setItem(storage, JSON.stringify(publication));
        track('replay_published');
        void refreshJourney('publish_replay').catch(() => {});
        toast('Published to Community Replays.');
      }
    } catch {
      toast('Could not confirm the change. Check your connection and browser storage.');
    } finally {
      button.disabled = false;
      update();
      if (button.isConnected) refresh?.();
    }
  };
  return button;
}

export function managedReplays(codes: Set<string>, refresh: () => void) {
  return publications()
    .filter((p) => !codes.has(p.code))
    .map((p) => {
      const card = el('<article class="card"><strong>Published replay</strong><time></time></article>');
      card.querySelector('time')!.textContent = new Date(p.started).toLocaleString();
      card.append(publicationButton(p, refresh)!);
      return card;
    });
}

export function gallery(list: HTMLElement, watch: (item: Recording) => void) {
  const more = el<HTMLButtonElement>('<button class="btn ghost">Load more</button>');
  list.replaceChildren(more);
  let cursor = '';
  async function load() {
    more.disabled = true;
    more.textContent = 'Loading…';
    try {
      const res = await fetch('/api/community' + cursor);
      if (!res.ok) throw Error();
      const page: { entries: CommunityEntry[]; more: boolean } = await res.json();
      if (more.parentElement !== list) return;
      for (const entry of page.entries) {
        const { id, names, moves, ms, published } = entry;
        const card = el(`<article class="card">
          <header><strong>${entry.mode === 'bot' ? 'Vs Bot Champion · Local' : entry.team ? 'Team Battle' : entry.mode === 'friends' ? 'Friends' : 'Quick Match'}</strong><span class="tag">${names.length} players</span></header>
          <div class="lineup">${names.map((name, i) => `<span>${avatarPortrait(i, { empty: false, cos: decodePortrait(entry.portraits?.[i]) })}${esc(name)}</span>`).join('')}</div>
          <p>${moves} moves · ${duration(ms)}</p><time class="muted">Published ${new Date(published).toLocaleString()}</time>
          <footer><button class="btn entry">▶ Watch</button></footer></article>`);
        const button = card.querySelector('button')!;
        button.after(publicShareButton(id));
        button.onclick = async () => {
          button.disabled = true;
          track('public_replay_play_clicked');
          try {
            const recording = await fetchCommunityRecording(id);
            if (card.isConnected && !card.closest('[hidden]')) {
              watch(recording);
              track('public_replay_opened');
            }
          } catch {
            toast('Replay unavailable. Refresh Community Replays to try again.');
          } finally {
            button.disabled = false;
          }
        };
        more.before(card);
        cursor = '?before=' + published + '&id=' + id;
      }
      if (!page.more) more.remove();
      if (!list.children.length)
        list.append(
          el(
            '<div class="card center">No public replays yet. Publish an online or Champion match from My Replays.</div>',
          ),
        );
      more.textContent = 'Load more';
    } catch {
      more.textContent = 'Could not load replays · Retry';
    } finally {
      more.disabled = false;
    }
  }
  more.onclick = load;
  void load();
}
