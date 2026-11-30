export async function authenticatedJsonRequest(
  url: string, body: unknown, getToken: (refresh: boolean, rejectedToken?: string) => Promise<string>, request: typeof fetch = fetch,
): Promise<Response> {
  let rejectedToken: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getToken(attempt === 1, rejectedToken);
    const response = await request(url, { method: 'POST', headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${token}`,
    }, body: JSON.stringify(body) });
    if (response.status !== 401 || attempt === 1) return response;
    rejectedToken = token;
    await response.body?.cancel();
  }
  throw new Error('Please sign in again. Your queued books have not been registered.');
}

export class StaffSignInRequiredError extends Error {
  constructor() { super('Please sign in again to continue. This lookup has not registered any books.'); }
}

type AuthError = { status?: number; code?: string; name?: string };
export function temporaryAuthFailure(error: AuthError) {
  return !error.status || error.status === 429 || error.status >= 500 || error.name === 'AuthRetryableFetchError';
}

type SessionResult = { data: { session: { access_token: string } | null }; error: AuthError | null };
type StaffAuth = { getSession: () => Promise<SessionResult>; refreshSession: () => Promise<SessionResult> };

// One refresh per rejected token, including late 401 responses from parallel workers.
export function createStaffTokenProvider(auth: StaffAuth) {
  let refreshing: Promise<string> | null = null;
  const read = (result: SessionResult) => {
    if (result.error && temporaryAuthFailure(result.error)) throw new Error('Staff authentication is temporarily unavailable. Please retry shortly.');
    if (result.error || !result.data.session) throw new StaffSignInRequiredError();
    return result.data.session.access_token;
  };
  return async (refresh: boolean, rejectedToken?: string) => {
    if (refreshing) return refreshing;
    const current = read(await auth.getSession());
    if (!refresh || (rejectedToken && current !== rejectedToken)) return current;
    if (!refreshing) refreshing = auth.refreshSession().then(read).finally(() => { refreshing = null; });
    return refreshing;
  };
}
