export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status}).`, res.status);
  }
  return data;
}

export const api = {
  me: () => request('/auth/me'),
  login: (email, password) => request('/auth/login', { method: 'POST', body: { email, password } }),
  signup: (name, email, password) => request('/auth/signup', { method: 'POST', body: { name, email, password } }),
  logout: () => request('/auth/logout', { method: 'POST' }),

  groups: () => request('/groups'),
  createGroup: (payload) => request('/groups', { method: 'POST', body: payload }),
  group: (id) => request(`/groups/${id}`),
  updateGroup: (id, payload) => request(`/groups/${id}`, { method: 'PATCH', body: payload }),
  deleteGroup: (id) => request(`/groups/${id}`, { method: 'DELETE' }),

  addMember: (groupId, payload) => request(`/groups/${groupId}/members`, { method: 'POST', body: payload }),
  updateMember: (memberId, payload) => request(`/members/${memberId}`, { method: 'PATCH', body: payload }),
  deleteMember: (memberId) => request(`/members/${memberId}`, { method: 'DELETE' }),

  createBill: (groupId, payload) => request(`/groups/${groupId}/bills`, { method: 'POST', body: payload }),
  updateBill: (billId, payload) => request(`/bills/${billId}`, { method: 'PUT', body: payload }),
  deleteBill: (billId) => request(`/bills/${billId}`, { method: 'DELETE' }),

  addSettlement: (groupId, payload) => request(`/groups/${groupId}/settlements`, { method: 'POST', body: payload }),
  deleteSettlement: (settlementId) => request(`/settlements/${settlementId}`, { method: 'DELETE' }),
};
