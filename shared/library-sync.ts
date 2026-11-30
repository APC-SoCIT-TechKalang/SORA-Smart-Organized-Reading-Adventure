type LibraryChannel = {
  on(event: 'postgres_changes', filter: {event: '*'; schema: string; table?: string}, callback: () => void): LibraryChannel;
  subscribe(callback: (status: string) => void): LibraryChannel;
};
type LibraryClient = { channel(name: string): LibraryChannel; removeChannel(channel: never): unknown };

/** Coalesce events, serialize refreshes and recover after reconnect or visibility changes. */
export function subscribeLibraryChanges(client: LibraryClient, refresh: () => Promise<unknown>, schema = 'sora_v2') {
  let stopped = false, running = false, dirty = false;
  let connected = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = async () => {
    if (stopped || document.hidden) return;
    if (running) { dirty = true; return; }
    running = true;
    try { await refresh(); } catch { /* The caller retains its last successful snapshot. */ }
    finally { running = false; if (dirty && !stopped) { dirty = false; schedule(); } }
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => void flush(), 300); };
  const channel = client.channel(`library-sync-${Math.random().toString(36).slice(2)}`);
  for (const table of ['library_data_revision', 'books', 'book_copies', 'sessions', 'seats', 'users', 'quests', 'user_quests']) {
    channel.on('postgres_changes', { event: '*', schema, table }, schedule);
  }
  channel.subscribe(status => {
    if (status === 'SUBSCRIBED') {
      if (connected) schedule();
      connected = true;
    }
  });
  const visible = () => { if (!document.hidden) schedule(); };
  document.addEventListener('visibilitychange', visible);
  const fallback = setInterval(visible, 60000);
  return () => { stopped = true; clearTimeout(timer); clearInterval(fallback); document.removeEventListener('visibilitychange', visible); void client.removeChannel(channel as never); };
}
