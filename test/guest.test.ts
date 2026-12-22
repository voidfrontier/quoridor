import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

function storage(name = '') {
  const data = new Map([['qp.name', name]]);
  vi.stubGlobal('localStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) });
}

it('requires a choice for new guests and remembers keeping a generated name', async () => {
  storage();
  const { guest, setGuestName } = await import('../src/client/guest');
  expect(guest().nameConfirmed).toBe(false);
  const { id, name } = guest();
  setGuestName(' <> ');
  expect(guest().nameConfirmed).toBe(false);
  setGuestName(name);
  vi.resetModules();
  expect((await import('../src/client/guest')).guest()).toEqual({ id, name, nameConfirmed: true });
});

it.each([['HappyPanda', false], ['HappyPanda42', true]] as const)('migrates %s', async (name, confirmed) => {
  storage(name);
  const { guest, setGuestName } = await import('../src/client/guest');
  expect(guest().nameConfirmed).toBe(confirmed);
  setGuestName(' <Gilang> ');
  expect(guest()).toMatchObject({ name: 'Gilang', nameConfirmed: true });
});
