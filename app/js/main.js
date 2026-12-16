/* ══════════════════════════════════════════════════════════════════════
   MAIN: boot, shell (sidebar + header), routing, the clock tick.

   Rendering model: a view is a function that returns an HTML string. Any
   save() re-renders the current view on the next frame. That keeps every
   view stateless and makes tab switches instant: there are no
   transitions to wait for.
   ══════════════════════════════════════════════════════════════════════ */
import { S, save, saveQuiet, onChange, APP_VERSION } from './store.js';
import * as E from './engine.js';
import { applyTheme, loadBgImage, avatarFromFile } from './theme.js';
import { initDelegation, registerActions, runAction, toast, modalOpen, openModal } from './ui.js';
import { icon } from './icons.js';
import { esc, today, addDays, fmtTimer, fmtDate, fmtClock, pad, safeColor, scrolledPast } from './util.js';
import { ui, setRefresh, go } from './bus.js';
import { VIEWS, TAB_META } from './views/index.js';
import { focusOpen, stopAndRate } from './flows.js';
import { initNotify, nudgeTick, pomoReminderTick, notify, deviceNotify, pushState, enableNotifications, testNotification, pomoRows } from './notify.js';
import * as Sync from './sync.js';
import * as Notes from './views/notes.js';
import { startOnboarding } from './views/onboarding.js';
import * as fx from './fx.js';
import { dragging } from './drag.js';
import { finishLink } from './fin.js';
import { expireItems } from './shop.js';
import * as Points from './snapshots.js';
import * as Pomo from './pomo.js';
import * as Sleep from './sleep.js';
import * as Island from './island.js';
import './campaign-view.js';
import { redrawSegs, wireSegs } from './segslide.js';

const $ = id => document.getElementById(id);
const isDrawer = () => S().settings.sidebar === 'hidden' || matchMedia('(max-width: 760px)').matches;
const visibleTabs = () => S().settings.tabs.order.filter(t => !S().settings.tabs.hidden.includes(t));

/* ── shell ── */
function badgeFor(tab) {
  if (tab === 'habits') { const n = E.habitsDue(today()).filter(h => h.history[today()] !== 'done').length; return n && !E.isRest(today()) ? n : 0; }
  if (tab === 'review') return VIEWS.review.dueCount ? VIEWS.review.dueCount() : 0;
  if (tab === 'subs') return VIEWS.subs.dueSoon ? VIEWS.subs.dueSoon() : 0;
  return 0;
}
/* The sidebar's groups. A tab not listed here joins the last group. */
const NAV_GROUPS = [['Main', ['home', 'board', 'track', 'habits']], ['Plan', ['goals', 'calendar']], ['Life', ['gym', 'finance', 'shop', 'subs', 'review']]];
/** Keys for the tabs in their Settings order: 1 to 9, then - and =. 0 is Settings. */
const TAB_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '='];
const NAV_ICON = { home: 'nHome', board: 'nBoard', habits: 'nHabits', goals: 'nGoals', track: 'nTrack', calendar: 'nCalendar', gym: 'nGym', finance: 'nFinance', shop: 'nShop', subs: 'nSubs', review: 'nReview', settings: 'nSettings' };
function renderSide() {
  const st = S(), open = sideOpen(), tabs = visibleTabs();
  const item = (tab, key) => {
    const m = TAB_META[tab], b = badgeFor(tab);
    return `<button class="nav-item ${ui.tab === tab ? 'on' : ''}" data-act="nav.go" data-tab="${tab}" title="${esc(m.label)}${key ? ` (${key})` : ''}" ${ui.tab === tab ? 'aria-current="page"' : ''}>
      <span class="nav-ico">${icon(NAV_ICON[tab] || m.icon)}</span><span class="nav-lbl">${esc(m.label)}</span>${b ? `<span class="nav-badge">${b}</span>` : ''}${key ? `<span class="nav-key">${key}</span>` : ''}</button>`;
  };
  // number keys follow the tab order set in Settings, as before
  const keyOf = t => TAB_KEYS[tabs.indexOf(t)] || '';
  const listed = NAV_GROUPS.flatMap(g => g[1]);
  const groups = NAV_GROUPS.map(([name, ids], gi) => [name, tabs.filter(t => ids.includes(t) || (gi === NAV_GROUPS.length - 1 && !listed.includes(t) && t !== 'settings'))
    .sort((a, b) => tabs.indexOf(a) - tabs.indexOf(b))]).filter(g => g[1].length);
  // the person, once signed in: their username and picture (the dashboard's own name stays in the top bar)
  const inn = Sync.status().signedIn, who = inn ? (st.profile.username || 'Add your username') : 'Sign in';
  const pic = inn && typeof st.profile.avatar === 'string' && st.profile.avatar.startsWith('data:image/') ? `<img src="${esc(st.profile.avatar)}" alt="">` : icon('nLogo');
  $('side').innerHTML = `
    <div class="side-head"><button class="nav-item side-toggle" data-act="nav.toggle" title="${open ? 'Collapse the sidebar' : 'Show all tab names'}" aria-label="${open ? 'Collapse the sidebar' : 'Expand the sidebar'}" aria-expanded="${open}">
      <span class="nav-ico">${icon(open ? 'collapse' : 'expand')}</span></button>
      <span class="side-name">${esc(st.profile.name || 'Dashboard')}</span></div>
    <nav class="nav">${groups.map(([name, ids]) => `<div class="nav-grp"><div class="nav-grp-h">${esc(name)}</div>${ids.map(t => item(t, keyOf(t))).join('')}</div>`).join('')}</nav>
    <div class="side-foot">
      <button class="nav-item side-me" ${inn ? 'data-act="profile.open"' : 'data-act="nav.go" data-tab="settings" data-sub="sync"'} title="${esc(inn ? 'Your profile' : 'Sign in to sync')}"><span class="nav-ico"><span class="me-logo">${pic}</span></span><span class="nav-lbl">${esc(who)}</span></button>
      ${item('settings', '0')}
    </div>`;
  $('shell').classList.toggle('side-open', open);
}
const sideOpen = () => (isDrawer() ? ui.drawer : !!S().settings.sidebarOpen);

function clockText() {
  const d = new Date();
  if (S().settings.clock24 !== false) return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return `${d.getHours() % 12 || 12}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}
function renderTop() {
  const st = S();
  const sy = Sync.status(), ps = pushState();
  const bellOn = ps === 'subscribed' || ps === 'granted';
  const syncTitle = { idle: 'Synced', syncing: 'Syncing…', error: 'Sync problem: ' + sy.error, offline: 'Offline: changes are saved on this device', off: 'Sync is off' }[sy.state];
  $('top').innerHTML = `
    <button class="icon-btn menu-btn" data-act="nav.toggle" aria-label="Open menu">${icon('menu')}</button>
    <div class="top-lv">${st.settings.modules.rank && st.profile.onboarded ? (() => { const lv = E.levelState();
      return `<button class="lv-chip" data-act="level.open" style="--rk:${safeColor(lv.rank.cur.color, 'var(--accent)')}" title="Level ${lv.level}, ${esc(lv.rank.cur.name)}: ${lv.level >= E.LEVEL_MAX ? 'the top level' : `${lv.into} of ${lv.need} level XP to the next`}. Press for your stats." aria-label="Level ${lv.level}, ${esc(lv.rank.cur.name)}">
        <span class="lv-n"><i>LV</i><b id="lv-num">${lv.level}</b></span><span class="lv-r"><span class="lv-name ell">${esc(lv.rank.cur.name)}</span><span class="lv-bar"><i style="width:${lv.pct}%"></i></span></span></button>`; })() : ''}${st.profile.onboarded ? Notes.chipHtml() : ''}</div>
    <h1 class="top-name">${esc(st.profile.name || 'Dashboard')}</h1>
    <span class="orb-slot"></span>
    <div class="top-meta"><button class="clk-t" id="clock" data-act="clock.toggle" title="${S().settings.clock24 !== false ? 'Switch to the 12-hour clock' : 'Switch to the 24-hour clock'}">${clockText()}</button>
      <div class="clk-d">${esc(fmtDate(today(), { weekday: 'short', day: 'numeric', month: 'short' }))}</div></div>
    <div class="top-actions">
      ${sy.signedIn ? `<button class="icon-btn ${sy.state === 'error' ? 'tone-bad' : ''}" data-act="nav.go" data-tab="settings" data-sub="sync" title="${esc(syncTitle)}" aria-label="${esc(syncTitle)}">${icon(sy.state === 'error' || sy.state === 'offline' ? 'cloudOff' : 'cloud')}</button>`
        : sy.lost ? `<button class="icon-btn tone-bad sync-lost" data-act="nav.go" data-tab="settings" data-sub="sync" title="Signed out of sync: changes on this device are not reaching your account. Press to sign in." aria-label="Signed out of sync">${icon('cloudOff')}</button>` : ''}
      <button class="icon-btn ${bellOn ? 'on' : ''}" data-act="notify.bell" title="${bellOn ? 'Notifications on: tap to send a test' : 'Turn on notifications'}" aria-label="Notifications">${icon(bellOn ? 'bell' : 'bellOff')}</button>
    </div>`;
  $('ntab').innerHTML = st.profile.onboarded ? Notes.chipHtml() : '';   // the computer's hanging tab (the phone keeps its chip under the Level bar)
  Notes.align();
  Island.readout();                     // the redrawn bar lost the time beside the orb
  Island.place();                       // the orb's slot may have moved
}
/** The war row tucks up into the bar past 64px of scroll and returns below 16px (the island folds on its own band, 24 and 16px, island.js).
 *  It slides and fades inside the space it always takes, so tucking never changes the page's height: that is what made the stack flicker at the threshold.
 *  --tuck is how far the island below it rises to take its place. */
function stripSync() {
  const w = $('strip'); if (!w) return;
  const t = scrolledPast(w.classList.contains('tucked'), scrollY), s = w.querySelector('.strip');
  w.style.setProperty('--tuck', (s ? Math.max(0, s.offsetHeight - 1) : 0) + 'px');
  if (t !== w.classList.contains('tucked')) { w.classList.toggle('tucked', t); Island.follow(300); }   // the orb rides the island up
}
function renderStrip() {
  const c = S().game.campaign;
  if (!c.on || ui.tab === 'settings') { $('strip').innerHTML = ''; stripSync(); return; }      // not on Settings
  const day = Math.max(1, E.campaignDay()), p = `--p:${Math.min(100, Math.round(day / c.len * 100))}%`;
  if (c.rules) {
    const st = E.campaignStanding(), td = E.campaignToday(), used = Math.round(st.used * 10) / 10;
    $('strip').innerHTML = `<div class="strip-clip"><div class="strip ${c.red ? '' : 'red'}" style="${p}" data-act="campaign.open" role="button" tabindex="0" aria-label="Open the campaign">
      <span class="st-n">${esc(c.name)}</span><span class="st-d">Day <b>${Math.min(day, c.len)}</b> of ${c.len}</span>
      <span class="st-m">Held <b>${st.held}</b></span><span class="st-m">Slips <b>${used}</b> of ${c.slips}</span><span class="st-m">Today <b>${td.held}</b> of ${td.total}</span>
      ${E.canConclude() ? `<button class="btn sm primary" data-act="campaign.conclude">Conclude campaign</button>` : ''}
      <span class="st-bar"><i></i></span></div></div>`;
    stripSync(); return;
  }
  const left = Math.max(0, c.len - day), sb = E.scoreboard(), e7 = E.exec7();
  $('strip').innerHTML = `<div class="strip-clip"><div class="strip" style="${p}">
    <span class="st-n">${esc(c.name)}</span><span class="st-d">Day <b>${day}</b> of ${c.len}</span>
    <span class="st-m">Record <b>${sb.w}-${sb.l}</b></span>${e7 !== null ? `<span class="st-m">Exec 7d <b>${e7}%</b></span>` : ''}
    ${day > c.len ? `<button class="btn sm primary" data-act="campaign.conclude">Conclude campaign</button>` : ''}
    <span class="st-l"><b>${left}</b> ${left === 1 ? 'day' : 'days'} left</span><span class="st-bar"><i></i></span>
  </div></div>`;
  stripSync();
}

/* ── view rendering ── */
/** `entering` is true when a tab has just been opened: its panels rise in.
 *  On every other redraw, anything that changed place glides there. */
function renderView(entering = false) {
  const root = $('view'), view = VIEWS[ui.tab] || VIEWS.home;
  // The tab makes its entrance again when what was drawn is replaced while it
  // was still coming in, or when it was only a loading placeholder: otherwise
  // the real content would snap into place with no motion at all.
  // A loading placeholder being replaced by the real content is the tab's entrance.
  if (!entering && root.querySelector('[data-loading]')) entering = true;
  // keep inner scroll positions, the focused field and unsaved typing across a re-render
  const scrolls = {}, typed = {};
  root.querySelectorAll('[data-scroll]').forEach(el => { scrolls[el.dataset.scroll] = [el.scrollLeft, el.scrollTop]; });
  if (!entering) root.querySelectorAll('input[data-fk], textarea[data-fk]').forEach(el => { if (el.value !== el.defaultValue) typed[el.dataset.fk] = el.value; });
  const ae = document.activeElement;
  const fk = ae && root.contains(ae) && ae.dataset ? ae.dataset.fk : null;
  // a focused button (no data-fk) is found again by all its data-* values, so focus does not drop to the page;
  // never a delete or clear button, where the same values can name the next item and a held Enter would remove it too
  const keep = !fk && ae && root.contains(ae) && ae.dataset && ae.dataset.act && !/del|remove|clear/i.test(ae.dataset.act) ? { ...ae.dataset } : null;
  const before = entering ? null : fx.snapshot(root);
  root.className = 'view' + (view.wide ? ' wide' : '');
  root.dataset.tab = ui.tab;
  // charts read this to draw themselves in, with their own class that outlasts
  // the short entrance: otherwise a ring with many parts was cut off part-way
  ui.entering = entering;
  redrawSegs(root, view.render(), entering);   // keeps the sliding switches (segslide.js)
  if (view.mount) view.mount(root);
  Object.keys(scrolls).forEach(k => { const el = root.querySelector(`[data-scroll="${CSS.escape(k)}"]`); if (el) { el.scrollLeft = scrolls[k][0]; el.scrollTop = scrolls[k][1]; } });
  Object.keys(typed).forEach(k => { const el = root.querySelector(`[data-fk="${CSS.escape(k)}"]`); if (el && el.value === el.defaultValue) el.value = typed[k]; });
  if (fk) {
    const el = root.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* not a text field */ } }
  } else if (keep && !root.contains(ae)) {
    const sel = Object.entries(keep).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(v)}"]`).join('');
    [...root.querySelectorAll(sel)].find(x => Object.keys(x.dataset).length === Object.keys(keep).length)?.focus({ preventScroll: true });
  }
  fx.afterRender(root);
  if (entering) fx.enter(root); else fx.glide(root, before, { hold: ui.flipHold || 0 });
  ui.flipHold = 0;
}
function renderAll(entering = false) { renderSide(); renderTop(); renderStrip(); renderView(entering); Island.sync(); }

let queued = false, deferred = false, pressing = false;
function scheduleRender(kind) {
  const remote = kind === 'sync' || kind === 'replace';
  // A change arriving from another device must not yank a view out from
  // under someone typing in it; it is applied when they leave the field.
  const ae = document.activeElement;
  if (remote && ae && $('view').contains(ae) && /^(INPUT|TEXTAREA)$/.test(ae.tagName) && ae.value) { deferred = true; return; }
  // Nor may it replace a button between the press and the release: the
  // click would land on nothing and whatever was being added would be lost.
  if (remote && (pressing || dragging())) { deferred = true; return; }
  // While a tab is making its entrance, redraws that nobody asked for (a sync
  // landing, data finishing loading in the background) wait until it is done,
  // then glide in. Redrawing at once restarted the entrance, so a tab opened for
  // the first time seemed to load two or three times. A redraw the owner caused
  // (a press or a key in the last moment) still happens at once, unless the tab
  // is replacing its loading placeholder.
  if (fx.entering() && performance.now() - lastInput > 600 && !$('view').querySelector('[data-loading]')) {
    clearTimeout(afterEntrance);
    afterEntrance = setTimeout(() => scheduleRender(kind), Math.max(30, fx.enteringLeft() + 30));
    return;
  }
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; deferred = false; renderAll(); });
}
let afterEntrance = 0, lastInput = 0;
['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => { lastInput = performance.now(); }, true));
const flushDeferred = () => setTimeout(() => { if (deferred && !pressing) scheduleRender('ui'); }, 80);
document.addEventListener('pointerdown', () => { pressing = true; }, true);
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { pressing = false; if (deferred) flushDeferred(); }, true));
// Leaving a field by pressing a button fires this before the click: wait for
// the click to be delivered (see above) before redrawing.
document.addEventListener('focusout', () => { if (deferred && !pressing) flushDeferred(); });

function route() {
  const raw = (location.hash.replace(/^#\/?/, '') || 'home').split('/')[0];
  const tab = VIEWS[raw] ? raw : 'home';
  const changed = tab !== ui.tab || firstRoute;
  firstRoute = false;
  ui.tab = tab;
  if (isDrawer()) ui.drawer = false;
  deferred = false;
  if (changed) window.scrollTo(0, 0);            // before drawing, so the entrance measures the new page from the top
  renderAll(changed);
}
let firstRoute = true;

/* ── time ── */
/* With sync on, a copy that has not pulled since the page came into view may be hours old, and the session must
   not end or split from it (pomo.js). A hidden page is never fresh: sync does not poll then, but the tick still runs.
   Registered before initSync's own listener, so the pull that one starts counts. */
const seenNow = () => (document.visibilityState === 'visible' ? Date.now() : Infinity);
let seenAt = seenNow();
document.addEventListener('visibilitychange', () => { seenAt = seenNow(); });
Pomo.setFresh((t = 0) => Sync.freshSince(Math.max(seenAt, t)));

/* A block end, break end or grace end while the app is on screen with the session hidden: the phone alert stays
   quiet then (sw.js) and only the session screen sounds, so the page says each one itself, once. */
let pomoFrom = null;
const pomoSaid = new Set();
function pomoMoments(now) {
  const p = S().game.pomo, from = pomoFrom;
  pomoFrom = document.hidden ? null : now;           // out of sight the phone alert speaks, and coming back does not replay it
  if (!p || from == null || S().settings.notify.pomo === false) return;
  for (const a of pomoRows(p, from)) {
    if (a.at > now || pomoSaid.has(a.key) || /:(block|break)$/.test(a.key)) continue;   // those two are pomoReminderTick's
    pomoSaid.add(a.key);
    if (!focusOpen()) toast(a.title, a.body, { sound: 'done', ms: 20000, buttons: [{ label: 'Open your session', run: () => runAction('focus.show') }] });
  }
}

function tick() {
  if (S().game.pomo) Pomo.reconcile();               // catches the overrun, and a timer stopped while the page slept
  pomoMoments(Date.now());
  pomoReminderTick();
  const c = $('clock'); if (c) c.textContent = clockText();
  Island.tick();
  const v = VIEWS[ui.tab];
  if (v && v.tick && !document.hidden) v.tick($('view'));
}
function announceSettlement(r) {
  if (!r.settled.length) return;
  const st = S(), L = st.settings.labels, n = st.game.notif, y = addDays(today(), -1);
  // Said once, for yesterday, the first time the dashboard is opened on a
  // new day. A day settled again later (after a sync brought in more of its
  // facts, say) is re-scored quietly.
  const d = r.settled[r.settled.length - 1];
  if (d.date === y && (n.ann || '') < y) {
    n.ann = y; saveQuiet();
    const body = d.v === 'R' ? 'Nothing was scored.'
      : `You scored ${d.x} XP and ${L.shadow} scored ${d.s}.` + (d.ex != null ? ` You finished ${d.ex}% of your mission.` : '');
    toast(`${fmtDate(d.date)}: ${d.v === 'R' ? 'rest day' : d.v === 'W' ? 'you won' : 'you lost'}`, body, { kind: d.v === 'W' ? 'good' : '', ms: 12000, sound: d.v === 'W' ? 'win' : '' });
  }
  // The last day of a month has just been scored: say how the month went, once.
  const last = r.settled[r.settled.length - 1].date.slice(0, 7);
  if (st.settings.modules.shadow && last < today().slice(0, 7) && st.game.notif.month !== last) {
    st.game.notif.month = last; saveQuiet();
    const b = E.monthBoard(last);
    if (b.w + b.l > 0) {
      const name = new Date(+last.slice(0, 4), +last.slice(5) - 1, 1).toLocaleDateString(undefined, { month: 'long' });
      notify(`${name}: ${b.w} won, ${b.l} lost`, b.result === 'won' ? 'You won the month. A new one starts today.' : b.result === 'lost' ? `${L.shadow} won the month. A new one starts today, level again.` : 'The month ended level. A new one starts today.', { kind: b.result === 'won' ? 'good' : '', tag: 'hq-month', key: `month:${last}` });
    }
  }
}
/** Say so when a level or a rank has been gained since the last look. */
function checkLevel() {
  const st = S();
  if (!st.profile.onboarded || !st.settings.modules.rank) return;
  const lv = E.levelState(), n = st.game.notif, seen = n.level;
  if (seen === lv.level) return;
  n.level = lv.level; saveQuiet();
  if (seen == null || lv.level < seen) return;                       // first run, or a setting changed the sums: nothing to celebrate
  const was = E.rankForLevel(seen).cur, ranked = was.name !== lv.rank.cur.name;
  const left = lv.level >= E.LEVEL_MAX ? 'The top level' : `${lv.need - lv.into} level XP to level ${lv.level + 1}`;
  const shown = fx.levelUp({ from: seen, to: lv.level, rank: lv.rank.cur.name, color: safeColor(lv.rank.cur.color, ''), ranked, pct: lv.pct,
    next: ranked ? (lv.rank.next ? `Level ${lv.level}. ${lv.rank.next.name} begins at level ${lv.rank.next.lv}` : `Level ${lv.level}. The highest rank`) : left });
  if (!shown) {                                                      // motion is off, or the page is in the background: say it quietly
    fx.sound('win');
    notify(ranked ? `You are now ${lv.rank.cur.name}` : `Level ${lv.level}`, ranked ? `Level ${lv.level}. A new rank.` : left + '.', { kind: 'good', ms: ranked ? 12000 : 7000, tag: 'hq-level', key: `level:${lv.level}` });
  }
  renderTop();
  const chip = document.querySelector('.lv-chip'); if (chip) fx.shine(chip);
}
/* A lost sign-in is said out loud: once when it happens (and once a day after
 that), with the device's own notification when the app is out of sight. The
 top bar stays red until it is fixed. */
let lostSaid = false;
function sayLost() {
  if (!Sync.status().lost || lostSaid) return;
  lostSaid = true;
  const title = 'You are signed out of your account', body = "Changes on this device are not reaching your account. Sign in again under Settings > Sync; nothing on this device is lost.";
  toast(title, body, { kind: 'bad', ms: 20000 });
  // the server cannot push to a device that is signed out, so the device says it itself
  if (document.visibilityState !== 'visible') { S().game.notif.lostSaid = today(); saveQuiet(); deviceNotify(title, body, 'hq-signedout'); }
}
// going out of sight while signed out: the device says it once a day
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') return; if (Sync.status().lost && S().game.notif.lostSaid !== today()) { S().game.notif.lostSaid = today(); saveQuiet(); deviceNotify('You are signed out of your account', 'Sign in again under Settings > Sync so your changes reach your account.', 'hq-signedout'); } });
function dayStart() {
  ui.day = today();
  Points.keep('daily');                                  // a restore point a day, kept on this device
  if (Sync.status().lost) { lostSaid = false; setTimeout(sayLost, 2000); }   // a new day: say it again
  E.closeStaleTimers();
  E.processHabitMisses();
  announceSettlement(E.settlePending());
  // Yesterday is scored; its finished tasks no longer need to sit on the board.
  if (S().settings.autoClearDone) E.clearDone(today());
  // Anything bought whose expiry date has passed goes back on the shopping list.
  const out = expireItems();
  if (out.length) toast(out.length === 1 ? `${out[0].name} has expired` : `${out.length} things have expired`, out.length === 1 ? 'It is back on your shopping list.' : `${out.slice(0, 4).map(x => x.name).join(', ')}${out.length > 4 ? ' and more' : ''} are back on your shopping list.`, { ms: 12000 });
}
function housekeeping() {
  if (!S().profile.onboarded) return;
  if (ui.day !== today()) { dayStart(); renderAll(); }
  nudgeTick();
  const cue = E.campaignCue(); if (cue) Island.speak(cue);
  Sleep.tick();
  E.checkLiveRecords().forEach(b => {
    const def = E.RECORD_DEFS[b.key];
    if (S().settings.notify.records === false) return;
    notify('You set a new record', `${def.label}: ${E.fmtRecord(b.key, b.v)}. Your previous best was ${E.fmtRecord(b.key, b.prev)}. ${b.key === 'xp' ? E.voice('pb') : ''}`.trim(), { kind: 'good', tag: 'hq-record', key: `record:${b.key}:${today()}:${b.v}` });
  });
}

/* ── actions ── */
/* The signed-in person: username and a round picture. Written to the live state on save, so a sync landing meanwhile is kept. */
function openProfile() {
  const p = S().profile, sy = Sync.status();
  let pic = p.avatar || '';
  const face = () => pic ? `<img src="${esc(pic)}" alt="Your picture">` : icon('nLogo');
  const m = openModal({
    title: 'Your profile', submit: 'Save',
    body: `<div class="prof"><span class="prof-pic" id="prof-pic">${face()}</span>
        <div class="row wrap"><button type="button" class="btn" id="prof-choose">Choose a picture</button><input type="file" accept="image/*" id="prof-file" hidden tabindex="-1"><button type="button" class="btn ghost" id="prof-rm" ${pic ? '' : 'hidden'}>Remove</button></div></div>
      <div class="field"><label for="prof-name">Username</label><input class="input" id="prof-name" name="username" value="${esc(p.username || '')}" maxlength="40" autocomplete="nickname" autofocus></div>
      ${sy.signedIn ? `<div class="field"><label>Signed in as</label><div>${esc(sy.email)}</div></div>` : ''}`,
    onSubmit: d => { const pr = S().profile; pr.username = String(d.username || '').trim().slice(0, 40); pr.avatar = pic; saveQuiet(); renderSide(); }
  });
  const root = (m && m.el) || document;
  const show = () => { const el = root.querySelector('#prof-pic'); if (el) el.innerHTML = face(); const rm = root.querySelector('#prof-rm'); if (rm) rm.hidden = !pic; };
  root.querySelector('#prof-file')?.addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try { pic = await avatarFromFile(f); show(); } catch (err) { toast('Could not use that picture', err.message, { kind: 'bad' }); }
  });
  root.querySelector('#prof-choose')?.addEventListener('click', () => root.querySelector('#prof-file').click());
  root.querySelector('#prof-rm')?.addEventListener('click', () => { pic = ''; show(); });
}
function shortcutsModal() {
  const rows = [['1 - 9, -, =', 'Jump to a tab'], ['0', 'Settings'], ['L', S().settings.labels.lockIn + ' on the top task, or open the running timer'], ['O', 'Press the orb for its next message'], ['N', 'New task'], ['J', 'Open your quick notes'], ['S', 'Stop the running timer'], ['[', 'Expand / collapse the sidebar'], ['?', 'This list'], ['Esc', 'Close a dialog']];
  openModal({ title: 'Keyboard shortcuts', cancel: 'Close', body: `<div class="list">${rows.map(([k, v]) => `<div class="li"><span class="kbd">${k}</span><span>${esc(v)}</span></div>`).join('')}</div>` });
}
registerActions({
  'nav.go': d => { if (d.sub) ui.settingsTab = d.sub; go(d.tab); },
  'nav.toggle': () => {
    if (isDrawer()) ui.drawer = !ui.drawer;
    else { S().settings.sidebarOpen = !S().settings.sidebarOpen; saveQuiet(); }
    renderSide();
    const side = $('side'); side.classList.add('name-in');       // the name fades in once, not on every redraw
    side.addEventListener('animationend', () => side.classList.remove('name-in'), { once: true });
  },
  'nav.close': () => { ui.drawer = false; renderSide(); },
  'clock.toggle': () => { S().settings.clock24 = S().settings.clock24 === false; E.invalidate(); save(); },
  'notify.bell': async () => {
    const ps = pushState();
    if (ps === 'subscribed' || ps === 'granted') { if (ps === 'granted' && Sync.signedIn()) await enableNotifications(); else await testNotification(); }
    else await enableNotifications();
    renderTop();
  },
  'help.shortcuts': shortcutsModal,
  'profile.open': openProfile,
  'campaign.conclude': () => VIEWS.settings.concludeCampaign()
});

document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || modalOpen() || focusOpen() || !S().profile.onboarded) return;
  const t = e.target;
  if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
  const k = e.key;
  if (TAB_KEYS.includes(k)) { const tab = visibleTabs()[TAB_KEYS.indexOf(k)]; if (tab) { e.preventDefault(); go(tab); } return; }
  const map = {
    '0': () => go('settings'),
    o: () => runAction('orb.press'),
    l: () => E.runningActivity() ? runAction('focus.show') : document.querySelector('[data-act="lock.in"]') ? document.querySelector('[data-act="lock.in"]').click() : (go('home')),
    n: () => VIEWS.board.newCard('today'),
    j: () => Notes.toggle(),
    s: () => { if (E.runningActivity()) stopAndRate(); },
    '[': () => document.querySelector('.side-toggle').click(),
    '?': shortcutsModal
  };
  const fn = map[k.toLowerCase()] || map[k];
  if (fn) { e.preventDefault(); fn(); }
});

/* ── boot ── */
async function boot() {
  initDelegation();
  wireSegs($('view'));   // every sliding switch in the tabs (segslide.js); #view itself is never replaced
  setRefresh(() => scheduleRender('ui'));
  applyTheme();
  loadBgImage();
  Sync.onLinkChoice(info => new Promise(resolve => {
    let done = false;
    const m = openModal({
      title: 'Which dashboard should this device use?', cancel: '',
      body: `<p class="muted">This device has “${esc(info.local)}”. Your account already has “${esc(info.remote)}”, last updated ${esc(`${new Date(info.updated).toLocaleDateString()} ${fmtClock(info.updated, S().settings.clock24 !== false)}`)}.</p>
        <p class="hint">Combine both keeps everything from each. Either of the others replaces one copy with the other; a restore point of what is replaced is kept on this device. After this, every device signed in to your account stays the same automatically.</p>`,
      footer: `<button type="button" class="btn" data-pick="local">Keep this device's</button>
        <button type="button" class="btn" data-pick="remote">Use my account's</button>
        <button type="button" class="btn primary" data-pick="merge">Combine both</button>`,
      onMount: el => el.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => { done = true; m.close(); resolve(b.dataset.pick); })),
      onClose: () => { if (!done) resolve(null); }
    });
  }));
  const landed = Sync.initSync();
  Sync.onStatus(() => { renderTop(); sayLost(); });
  setTimeout(sayLost, 3000);

  // With sync on, wait briefly for the cloud copy before settling any days,
  // so a day is never frozen from half the facts.
  if (Sync.signedIn()) await Promise.race([Sync.ready, new Promise(r => setTimeout(r, 5000))]);

  if (S().profile.onboarded) dayStart();
  onChange(kind => {
    if (kind === 'quota') { toast("Your browser's storage is full", 'That change could not be saved. Export a backup under Settings > Data.', { kind: 'bad', ms: 15000 }); return; }
    if (kind !== 'quiet') applyTheme();
    if (kind === 'sync' && S().profile.onboarded && $('onb-root').firstChild) { $('onb-root').innerHTML = ''; dayStart(); }   // a dashboard arrived from the account
    if (kind === 'sync' || kind === 'replace') { E.invalidate(); if (S().profile.onboarded) announceSettlement(E.settlePending()); }
    if (kind === 'sync' || kind === 'replace' || kind === 'save') Pomo.reconcile();   // the running timer is the source of truth
    if (kind !== 'quiet' && ui.inPlace) renderTop(); else if (kind !== 'quiet') scheduleRender(kind);
    if (kind !== 'quiet') setTimeout(checkLevel, 60);
  });
  window.addEventListener('hashchange', route);
  const stick = () => $('top').classList.toggle('stuck', window.scrollY > 6);
  window.addEventListener('scroll', stick, { passive: true }); stick();
  matchMedia('(max-width: 760px)').addEventListener('change', () => renderSide());
  route();
  Island.mount();
  addEventListener('scroll', stripSync, { passive: true });

  if (!S().profile.onboarded) startOnboarding(() => { dayStart(); renderAll(); });
  if (/[?&]state=/.test(location.search)) {
    finishLink().then(r => {
      if (!r) return;
      if (r.ok) toast('Bank linked', `${r.accounts} account${r.accounts === 1 ? '' : 's'} connected. Press Sync on the Finance tab to read your transactions.`, { kind: 'good', ms: 12000 });
      else toast('The bank link was not completed', r.error, { kind: 'bad', ms: 15000 });
    });
  }
  if (landed === 'recovery') VIEWS.settings.newPasswordModal();
  if (landed === 'confirmed') toast('Your email is confirmed', "You're signed in and sync is on.", { kind: 'good' });

  checkLevel();
  setInterval(tick, 1000);
  setInterval(housekeeping, 20000);
  setTimeout(housekeeping, 2500);
  initNotify().then(() => renderTop());
  console.info(`Dashboard v${APP_VERSION}`);
}
boot();
