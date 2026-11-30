export async function authenticatedJsonRequest(
  url: string, body: unknown, getToken: (refresh: boolean) => Promise<string>, request: typeof fetch = fetch,
): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getToken(attempt === 1);
    const response = await request(url, { method: 'POST', headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${token}`,
    }, body: JSON.stringify(body) });
    if (response.status !== 401 || attempt === 1) return response;
    await response.body?.cancel();
  }
  throw new Error('Please sign in again. Your queued books have not been registered.');
}
