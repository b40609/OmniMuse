// Preload only for the interactive, native board login. No proxy exceptions.
export function boardFetch(origin, send) {
  if (!/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net:18545$/.test(origin)) {
    throw new Error('Invalid private board origin')
  }
  return (url, init) => {
    if (url !== origin + '/api/cli-auth/challenges' || init?.method !== 'POST') {
      return send(url, init)
    }
    const headers = new Headers(init.headers)
    if (!headers.has('origin')) headers.set('origin', origin)
    return send(url, { ...init, headers, redirect: 'error' })
  }
}
