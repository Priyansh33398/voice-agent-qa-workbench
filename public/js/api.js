// Every request the browser sends to the server is in this file.

async function request(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return null;

  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

export function getCatalog() {
  return request('GET', '/api/catalog');
}

export function getCalls() {
  return request('GET', '/api/calls');
}

export function getCall(id) {
  return request('GET', `/api/calls/${encodeURIComponent(id)}`);
}

export function saveLabel(turnId, label) {
  return request('PUT', `/api/turns/${encodeURIComponent(turnId)}/labels`, label);
}

export function deleteLabel(id) {
  return request('DELETE', `/api/labels/${id}`);
}

export function getRuns() {
  return request('GET', '/api/runs');
}

export function getRun(id) {
  return request('GET', `/api/runs/${encodeURIComponent(id)}`);
}

export function startRun(agentVersion) {
  return request('POST', '/api/runs', { agentVersion });
}

export function compareRuns(base, candidate) {
  return request('GET', `/api/compare?${new URLSearchParams({ base, candidate })}`);
}
