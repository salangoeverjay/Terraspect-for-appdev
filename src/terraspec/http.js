// JSON requests to the TerraSpec API routes.
// Same-origin requests carry the Supabase session cookies; on 401 the app re-reads the session.

export const UNAUTHENTICATED_EVENT = 'terraspec:unauthenticated';

// Raw request with the session cookies (for non-JSON answers such as PDF downloads).
// Never throws on an error status; a 401 still tells the app the session is gone.
export async function apiRequest(url, { method = 'GET', body, accept = 'application/json' } = {}) {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: {
      Accept: accept,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (res.status === 401) window.dispatchEvent(new Event(UNAUTHENTICATED_EVENT));

  return res;
}

// GET a JSON data route. Throws on any error status (with the server's message when it sends one),
// so a failed load reaches the screen's error state instead of showing as an empty list.
export async function getJson(url) {
  return apiJson(url);
}

export async function apiJson(url, { method = 'GET', body } = {}) {
  const res = await apiRequest(url, { method, body });
  const isJson = (res.headers.get('content-type') || '').includes('json');
  const json = isJson ? await res.json().catch(() => ({})) : {};

  // A page (HTML) answering a data URL means the route does not exist yet: treat it as an error
  if (!res.ok || !isJson) {
    const firstError = json.errors ? Object.values(json.errors)[0]?.[0] : null;
    const error = new Error(firstError || json.message || json.error || 'Request failed.');
    error.status = res.ok ? 404 : res.status;
    error.data = json;
    throw error;
  }

  return json;
}
