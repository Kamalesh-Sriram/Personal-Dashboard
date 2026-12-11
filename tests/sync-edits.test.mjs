/* Sync and editing: an edit must survive the state being replaced under it
   (a sync merge, another tab), and sync must not re-merge its own upload.
   Runs the real store, sync and engine against a fake Supabase.  npm test */
import { test } from 'node:test';
import assert from 'node:assert/strict';

/* ── a browser, just enough of one ── */
const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const noop = () => {};
globalThis.window = { addEventListener: noop };
globalThis.document = { addEventListener: noop, visibilityState: 'visible' };
globalThis.location = { hash: '', pathname: '/' };
globalThis.history = { replaceState: noop };
if (!globalThis.navigator) globalThis.navigator = { onLine: true };

/* ── a fake Supabase: one dashboards row; updated_at comes back the way Postgres writes it ── */
const cloud = { row: null, fullFetches: 0 };
const pgStamp = iso => iso.replace('Z', '+00:00');
globalThis.fetch = async (url, opt = {}) => {
  const ok = body => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
  if (url.includes('/config')) return ok({ supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon' });
  if (url.includes('/rest/v1/dashboards')) {
    if (opt.method === 'POST') { const b = JSON.parse(opt.body); cloud.row = { state: b.state, updated_at: pgStamp(b.updated_at) }; return ok({}); }
    if (!cloud.row) return ok([]);
    if (url.includes('select=state')) { cloud.fullFetches++; return ok([JSON.parse(JSON.stringify(cloud.row))]); }
    return ok([{ updated_at: cloud.row.updated_at }]);
  }
  throw new Error('unexpected request ' + url);
};
mem.set('hq.v5.sync', JSON.stringify({ session: { access_token: 't', refresh_token: 'r', expires_at: 9e9, user: { id: 'u1', email: 'a@b.c' } }, linked: 'u1' }));

const Store = await import('../app/js/store.js');
const Sync = await import('../app/js/sync.js');
const E = await import('../app/js/engine.js');
const { S, save, touch } = Store;

function fresh() {
  const st = Store._setStateForTests(Store.defaultState());
  st.profile.onboarded = true;
  st.cards.today = [touch({ id: 'c1', text: 'Gym', subs: [] })];
  st.activities = [touch({ id: 'a1', name: 'Gym', emoji: '', color: '#00AAFF', weight: 'deep', isEscape: false, isRunning: false, lastStart: 0, sessions: [] })];
  E.invalidate();
  save();
  return st;
}

test('after its own upload, the next sync does not download the whole document', async () => {
  fresh();
  await Sync.pushNow();
  cloud.fullFetches = 0;
  await Sync.pullNow();
  assert.equal(cloud.fullFetches, 0);
});

test('sameStamp treats Z and +00:00 as the same instant, and null as different', () => {
  assert.equal(Sync.sameStamp('2026-12-11T10:00:00.123Z', '2026-12-11T10:00:00.123+00:00'), true);
  assert.equal(Sync.sameStamp(null, '2026-12-11T10:00:00.123Z'), false);
  assert.equal(Sync.sameStamp('x', 'x'), false);
});
