// Guest identity: a random id and a nickname kept in localStorage.

export interface Guest { id: string; name: string }

let cached: Guest | null = null;
const ADJ = ['Happy', 'Zippy', 'Brave', 'Sneaky', 'Bouncy', 'Lucky', 'Fuzzy', 'Mighty', 'Swift', 'Jolly'];
const NOUN = ['Panda', 'Otter', 'Fox', 'Koala', 'Gecko', 'Moose', 'Puffin', 'Llama', 'Tiger', 'Yeti'];

function uuid(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function guest(): Guest {
  if (cached) return cached;
  let id = '', name = '';
  try {
    id = localStorage.getItem('qp.id') ?? '';
    name = localStorage.getItem('qp.name') ?? '';
  } catch { /* private mode */ }
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) id = uuid();
  if (!name) name = ADJ[Math.floor(Math.random() * ADJ.length)] + NOUN[Math.floor(Math.random() * NOUN.length)];
  cached = { id, name };
  persist();
  return cached;
}

export function setGuestName(name: string) {
  const g = guest();
  g.name = name.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 16) || g.name;
  persist();
}

function persist() {
  try {
    localStorage.setItem('qp.id', cached!.id);
    localStorage.setItem('qp.name', cached!.name);
  } catch { /* private mode */ }
}
