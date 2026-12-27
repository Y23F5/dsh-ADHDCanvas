type Carrier = { __DSH_TRANSPORT__?: { fetch?: (url: string, init: RequestInit) => Promise<Response> } }

export function requestCanvas(path: string, init: RequestInit) {
  const url = new URL(path.slice(1), document.baseURI).href
  return (globalThis as Carrier).__DSH_TRANSPORT__?.fetch?.(url, init) ?? fetch(url, init)
}
