async function request(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return null;

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && url !== '/api/session') window.dispatchEvent(new Event('signedout'));
    throw new Error(data.error || `The server answered with status ${response.status}`);
  }
  return data;
}

const id = encodeURIComponent;

export const getSession = () => request('GET', '/api/session');
export const signIn = (name, password) => request('POST', '/api/session', { name, password });
export const signOut = () => request('DELETE', '/api/session');
export const changePassword = (currentPassword, newPassword) => (
  request('PUT', '/api/session/password', { currentPassword, newPassword })
);

export const getCatalog = () => request('GET', '/api/catalog');
export const getCalls = () => request('GET', '/api/calls');
export const getCall = (callId) => request('GET', `/api/calls/${id(callId)}`);
export const addCall = (call) => request('POST', '/api/calls', call);
export const updateCall = (callId, call) => request('PUT', `/api/calls/${id(callId)}`, call);
export const deleteCall = (callId) => request('DELETE', `/api/calls/${id(callId)}`);
export const importCalls = (calls) => request('POST', '/api/import/calls', calls);

export const saveLabel = (turnId, label) => request('PUT', `/api/turns/${id(turnId)}/labels`, label);
export const deleteLabel = (labelId) => request('DELETE', `/api/labels/${labelId}`);

export const getAgents = () => request('GET', '/api/agents');
export const addAgent = (agent) => request('POST', '/api/agents', agent);
export const updateAgent = (agentId, agent) => request('PUT', `/api/agents/${agentId}`, agent);
export const deleteAgent = (agentId) => request('DELETE', `/api/agents/${agentId}`);
export const testAgent = (agentId) => request('POST', `/api/agents/${agentId}/test`);

export const getRuns = () => request('GET', '/api/runs');
export const getRun = (runId) => request('GET', `/api/runs/${id(runId)}`);
export const startRun = (details) => request('POST', '/api/runs', details);
export const cancelRun = (runId) => request('POST', `/api/runs/${runId}/cancel`);
export const deleteRun = (runId) => request('DELETE', `/api/runs/${runId}`);
export const compareRuns = (base, candidate) => (
  request('GET', `/api/compare?${new URLSearchParams({ base, candidate })}`)
);

export const getUsers = () => request('GET', '/api/users');
export const addUser = (user) => request('POST', '/api/users', user);
export const setUserPassword = (userId, password) => request('PUT', `/api/users/${userId}/password`, { password });
export const deleteUser = (userId) => request('DELETE', `/api/users/${userId}`);
