// Guest identity: a random id and a nickname kept in localStorage.

export interface Guest { id: string; name: string; nameConfirmed: boolean }

let cached: Guest | null = null;
const ADJ = ['Happy', 'Zippy', 'Brave', 'Sneaky', 'Bouncy', 'Lucky', 'Fuzzy', 'Mighty', 'Swift', 'Jolly'];
const NOUN = ['Panda', 'Otter', 'Fox', 'Koala', 'Gecko', 'Moose', 'Puffin', 'Llama', 'Tiger', 'Yeti'];

export function uuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export function guest(): Guest {
  if (cached) return cached;
  let id = '', name = '', nameConfirmed = false;
  try {
    id = localStorage.getItem('qp.id') ?? '';
    name = localStorage.getItem('qp.name') ?? '';
    nameConfirmed = !!name && (localStorage.getItem('qp.nameConfirmed') === 'true'
      || !ADJ.some((adj) => NOUN.some((noun) => adj + noun === name)));
  } catch { /* private mode */ }
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) id = uuid();
  if (!name) name = ADJ[Math.floor(Math.random() * ADJ.length)] + NOUN[Math.floor(Math.random() * NOUN.length)];
  cached = { id, name, nameConfirmed };
  persist();
  return cached;
}

export function cleanNickname(name: string) {
  return name.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 16);
}

export function setGuestName(name: string) {
  const clean = cleanNickname(name);
  if (!clean) return;
  const g = guest();
  g.name = clean;
  g.nameConfirmed = true;
  persist();
}

function persist() {
  try {
    localStorage.setItem('qp.id', cached!.id);
    localStorage.setItem('qp.name', cached!.name);
    localStorage.setItem('qp.nameConfirmed', String(cached!.nameConfirmed));
  } catch { /* private mode */ }
}
