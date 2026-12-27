/** The one way this page writes to the bridge: JSON, with the header the bridge asks for on everything that changes something. */
export const HDR = { 'content-type': 'application/json', 'x-lead-hub': '1' }
export const postJson = (path: string, body: unknown, init: RequestInit = {}): Promise<Response> => fetch(path, { method: 'POST', headers: HDR, body: JSON.stringify(body), ...init })
