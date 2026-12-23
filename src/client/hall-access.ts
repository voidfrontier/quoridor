// Preserve the original card-only capability when a new badge cookie is issued.
// Neither the HttpOnly cookie nor the private badge identifier is exposed here.
export function rememberHallProof(pid: string, response: Response) {
  const proof = response.headers.get('X-Hall-Proof');
  if (!response.ok || !proof) return;
  try {
    const key = 'qp.hall.' + pid;
    if (!localStorage.getItem(key)) localStorage.setItem(key, proof);
  } catch { /* The normal cookie path still works without local storage. */ }
}

export function hallHeaders(pid: string) {
  const headers = new Headers();
  try {
    const proof = localStorage.getItem('qp.hall.' + pid);
    if (proof) headers.set('X-Hall-Proof', proof);
  } catch { /* Storage can be disabled. */ }
  return headers;
}
