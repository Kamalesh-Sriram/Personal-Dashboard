/* SETTINGS: everything that can be personalised lives here. */
import { S, save, saveQuiet, replaceState, normalize, defaultState, DEFAULT_XP, DEFAULT_RANKS, DEFAULT_LEVEL, APP_VERSION, LS_KEY } from '../store.js';
import * as E from '../engine.js';
import { registerActions, runAction, openModal, confirmDialog, toast, switchHtml, segHtml } from '../ui.js';
import { swHtml } from '../segslide.js';
import { icon } from '../icons.js';
import { esc, today, addDays, uid, safeColor, clamp, deepClone, dayOffsetMin, fmtMinOfDay, fmtClock } from '../util.js';
import { ui, refresh } from '../bus.js';
import { applyTheme, ACCENTS, setBgMedia, clearBgImage, hasBgImage, DIAL_DEFAULTS } from '../theme.js';
import { TAB_META } from './tabs.js';
import * as Sync from '../sync.js';
import * as Points from '../snapshots.js';
import * as fx from '../fx.js';
import { idbGet, idbSet } from '../idb.js';
import { applyPreset, parseSteps, wholeIn } from '../pomocalc.js';
import { pushState, enableNotifications, testNotification, planStatus, replanNow } from '../notify.js';

const TABS = [['look', 'Look'], ['layout', 'Layout'], ['day', 'Day & scoring'], ['game', 'Game'], ['notify', 'Notifications'], ['sync', 'Sync'], ['data', 'Data'], ['about', 'About']];
const set = () => S().settings;
/* The colours already used around the dashboard: the accents and the tag palette. */
const RING_COLORS = ['#2BD4F0', '#8AB4F8', '#2BF0A0', '#56CFB2', '#FFD93D', '#F5A623', '#F28B82', '#FF4D5E', '#C58AF9', '#9B6EF0', '#E8EEF2'];
const minToHm = m => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(Math.round(m % 60)).padStart(2, '0');

/* ── small builders ── */
const row = (title, hint, control) => `<div class="set-row"><div class="grow"><div class="set-t">${title}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div><div class="set-c">${control}</div></div>`;
const text = (path, value, attrs = '') => `<input class="input" value="${esc(value)}" data-change="set.text" data-path="${path}" ${attrs}>`;
const num = (path, value, min, max, step = 1) => `<input class="input" type="number" value="${esc(value)}" min="${min}" max="${max}" step="${step}" data-change="set.num" data-path="${path}" style="width:96px">`;
const toggle = (path, on) => switchHtml('set.toggle', on, `data-path="${path}"`);
const seg = (path, options, cur) => swHtml(segHtml('set.pick', options, cur).replace(/data-act="set.pick"/g, `data-act="set.pick" data-path="${path}"`), 'set-' + path);
const range = (path, value, min, max, unit = '') => `<div class="row" style="min-width:210px"><input type="range" min="${min}" max="${max}" value="${value}" data-input="set.range" data-change="set.rangeDone" data-path="${path}" aria-label="${path}"><span class="tiny dim" style="width:42px;text-align:right" data-out="${path}">${value}${unit}</span></div>`;

function getPath(path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), S()); }
function setPath(path, value) {
  const keys = path.split('.'), last = keys.pop();
  const obj = keys.reduce((o, k) => (o[k] == null ? (o[k] = {}) : o[k]), S());
  obj[last] = value;
}

/* ── sections ── */
function lookHtml() {
  const s = set(), st = S(), camp = st.game.campaign.on;
  return `<section class="card"><div class="card-h"><span class="eyebrow">Identity</span></div>
      ${row('Dashboard name', 'Shown at the top of every page and as the browser tab title.', text('profile.name', st.profile.name, 'maxlength="40"'))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Theme</span></div>
      ${camp ? `<div class="notice">${icon('crosshair')} A campaign is running, so the red campaign theme is in force. Your own theme below returns the moment the campaign ends.</div>` : ''}
      ${row('Accent colour', 'Used for buttons, progress and highlights. Text on it switches between black and white automatically.',
        `<div class="swatches">${ACCENTS.map(([n, c]) => `<button class="swatch ${s.accent.toLowerCase() === c.toLowerCase() ? 'on' : ''}" style="background:${c}" data-act="set.accent" data-c="${c}" title="${n}" aria-label="${n}"></button>`).join('')}
          <input type="color" class="input" value="${safeColor(s.accent)}" data-change="set.accentCustom" title="Any colour" aria-label="Custom accent colour"></div>`)}
      ${row('Typeface', 'Classic uses Instrument Sans and IBM Plex Mono and loads from Google Fonts. The other four are already on your device, so nothing is fetched.', seg('settings.font', [['classic', 'Classic'], ['system', 'System'], ['rounded', 'Rounded'], ['serif', 'Serif'], ['mono', 'Mono']], s.font))}
      ${row('Corners', '', seg('settings.corners', [['soft', 'Soft'], ['sharp', 'Sharp']], s.corners))}
      ${row('Density', 'Compact fits more on screen.', seg('settings.density', [['comfortable', 'Comfortable'], ['compact', 'Compact']], s.density))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Home dial</span><button class="btn sm ghost" data-act="set.dialReset">Follow the theme</button></div>
      <p class="hint" style="margin-bottom:4px">Each of these rings can have its own colour. These stay as you set them during a campaign too.</p>
      ${[['day', 'Day ring', 'The outer bars: how much of your working day has passed.'], ['rival', 'Rival ring', `The thin arc and the notch: where ${esc(s.labels.shadow)} is now and where he will finish.`]].map(([k, t, h]) =>
        (cur => row(t, h, `<div class="swatches dial-sw"><button class="swatch sm auto ${/^#/.test(cur || '') ? '' : 'on'}" data-act="set.dialPick" data-k="${k}" data-c="" title="Follow the theme" aria-label="Follow the theme">A</button>
          ${RING_COLORS.map(c => `<button class="swatch sm ${(cur || '').toLowerCase() === c.toLowerCase() ? 'on' : ''}" style="background:${c}" data-act="set.dialPick" data-k="${k}" data-c="${c}" aria-label="${c}"></button>`).join('')}
          <input type="color" class="input" value="${safeColor(/^#/.test(cur || '') ? cur : '', safeColor(s.accent))}" data-change="set.dial" data-k="${k}" title="Any colour: the picker takes RGB, HSL or hex" aria-label="${t}: any colour"></div>`))(s.dial[k] ?? DIAL_DEFAULTS[k])).join('')}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Motion and sound</span></div>
      ${row('Motion', 'Full: panels rise in when a tab opens, ticks draw themselves, things glide to their new place. Subtle keeps the fades and drops the rest. The "reduce motion" setting of your device always wins.', seg('settings.motion', [['full', 'Full'], ['subtle', 'Subtle'], ['off', 'Off']], s.reduceMotion ? 'off' : (s.motion || 'full')))}
      ${row('Sounds', 'A soft tick for a box, two notes for a finished task, a chord for the big moments. Made in the browser: no audio files are loaded.', `<div class="row">${toggle('settings.sound.on', s.sound.on)}<button class="btn sm" data-act="set.soundTry">Try it</button></div>`)}
      ${s.sound.on ? row('Volume', '', range('settings.sound.volume', s.sound.volume, 5, 100, '%')) : ''}
      ${row('Vibration', 'A short buzz on a tick or a drag. Android only: iPhones do not allow it from a website.', toggle('settings.haptics', s.haptics))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Background</span></div>
      ${row('Image or video', 'Stays on this device only: it is never uploaded or synced. Location data in a photo is stripped. A video plays muted on a loop and pauses when you leave the page.',
        `<div class="row wrap"><label class="btn sm">${icon('image')} ${hasBgImage() ? 'Replace' : 'Choose file'}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm" data-change="set.bgFile" hidden></label>
          ${hasBgImage() ? `<button class="btn sm danger" data-act="set.bgClear">Remove</button>` : ''}</div>`)}
      ${hasBgImage() ? `
        ${row('Show it', '', toggle('settings.bg.on', s.bg.on))}
        ${row('Dim', 'How strongly the background is darkened or lightened toward your theme. Kept at 35% or more so text always stays readable.', range('settings.bg.dim', s.bg.dim, 35, 95, '%'))}
        ${row('Blur', 'A little blur keeps a busy picture from fighting the content.', range('settings.bg.blur', s.bg.blur, 0, 30, 'px'))}` : ''}
        ${row('Panel opacity', 'How solid every window is, on the background or on plain black. Never below 55%.', range('settings.bg.glass', s.bg.glass, 55, 100, '%'))}
    </section>`;
}
function layoutHtml() {
  const s = set();
  return `<section class="card"><div class="card-h"><span class="eyebrow">Sidebar</span></div>
      ${row('Style', 'Rail keeps a slim strip of icons at the left that expands to show names. Hidden removes it entirely until you press the menu button. Phones always use the hidden style.', seg('settings.sidebar', [['rail', 'Icon rail'], ['hidden', 'Hidden']], s.sidebar))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Tasks</span></div>
      ${row('High tasks breathe', 'A soft glow in the task\'s tag colour that swells and settles, so High tasks catch your eye. Follows the motion setting.', toggle('settings.priGlow', s.priGlow))}
      ${row('Colour each column', 'Washes every column on the Tasks tab in its own colour, so Today, Next and the rest are told apart at a glance. Change the colours under Columns on that tab.', toggle('settings.colTint', s.colTint))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Tabs</span><span class="tiny dim">order sets the 1-9 shortcuts</span></div>
      <div class="list">${s.tabs.order.map((t, i) => `<div class="li"><span class="nav-ico">${icon(TAB_META[t].icon)}</span><span class="grow">${esc(TAB_META[t].label)}</span>
        <button class="icon-btn sm" data-act="set.tabMove" data-tab="${t}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up')}</button>
        <button class="icon-btn sm" data-act="set.tabMove" data-tab="${t}" data-d="1" ${i === s.tabs.order.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('down')}</button>
        ${t === 'home' ? '<span style="width:42px"></span>' : switchHtml('set.tabShow', !s.tabs.hidden.includes(t), `data-tab="${t}" aria-label="Show ${esc(TAB_META[t].label)}"`)}</div>`).join('')}</div>
    </section>`;
}
/* The Focus timer card: only the rows that apply to the timer you picked. */
function focusCard() {
  const s = set(), f = s.focus, pomo = f.mode === 'pomodoro', lad = f.ladder.on;
  const fnum = (k, min, max) => `<input class="input" type="number" value="${f[k]}" min="${min}" max="${max}" data-change="foc.num" data-k="${k}" style="width:96px">`;
  return `<section class="card"><div class="card-h"><span class="eyebrow">Focus timer</span></div>
      ${row('Timer', 'A session that is open keeps the plan it started with.', swHtml(segHtml('foc.mode', [['open', s.labels.lockIn], ['pomodoro', 'Pomodoro']], f.mode), 'foc-mode'))}
      ${pomo && !lad ? `${row('Preset', '', swHtml(segHtml('foc.preset', [['classic', 'Classic'], ['50-10', '50/10'], ['custom', 'Custom']], ['classic', '50-10'].includes(f.preset) ? f.preset : 'custom'), 'foc-preset'))}
      ${row('Focus minutes', '', fnum('focus', 5, 120))}
      ${row('Break minutes', '', fnum('brk', 1, 60))}
      ${row('Longer break minutes', 'Set it to 0 and you always get your normal break.', fnum('longBrk', 0, 60))}
      ${row('Longer break every', 'How many blocks you work before a longer break. Set it to 0 to never have one.', fnum('every', 0, 12))}` : ''}
      ${pomo ? row('Ladder', 'Blocks step down in length, like 50, 40, 30, 20, 10.', toggle('settings.focus.ladder.on', lad)) : ''}
      ${pomo && lad ? `${row('Ladder steps', 'Minutes, 5 to 120, up to eight, separated by commas.', `<input class="input" value="${esc(f.ladder.steps.join(', '))}" data-change="foc.steps" aria-label="Ladder steps" style="width:160px">`)}
      ${row('Ladder break minutes', '', num('settings.focus.ladder.brk', f.ladder.brk, 1, 60))}
      ${row('Ladder long break minutes', '', num('settings.focus.ladder.longBrk', f.ladder.longBrk, 0, 60))}` : ''}
      ${pomo ? `${row('Grace minutes', 'How long a break can run over before it counts as an escape.', num('settings.focus.grace', f.grace, 0, 15))}
      ${row('Keep the screen on', '', toggle('settings.focus.keepScreenOn', f.keepScreenOn))}` : ''}
      ${row(`How long ${esc(s.labels.lockIn)} holds`, `Seconds before you can hide or stop the focus view. Default 90 (1.5 minutes). 0 lets you stop at once.`, num('settings.lockSecs', s.lockSecs, 0, 3600, 15))}
    </section>`;
}
function dayHtml() {
  const s = set(), x = s.xp;
  const xpRow = (k, label, hint, min, max, step = 1) => row(label, hint, num('settings.xp.' + k, x[k], min, max, step));
  return `${focusCard()}
    <section class="card"><div class="card-h"><span class="eyebrow">Your day</span></div>
      ${row('Productive window', `The hours you intend to be working. The rival paces himself across it, and start delay is measured from its opening. ${dayOffsetMin() ? `These hours run past midnight, so your day does too: a new day starts at ${fmtMinOfDay(dayOffsetMin(), s.clock24 !== false)}, and anything before that still counts for the day before.` : 'For a day that runs past midnight, set an end time earlier than the start, for example 07:00 to 01:00.'}`,
        `<div class="row"><input class="input" type="time" value="${esc(s.window.start)}" data-change="set.window" data-path="settings.window.start" aria-label="Window start"><span>to</span><input class="input" type="time" value="${esc(s.window.end)}" data-change="set.window" data-path="settings.window.end" aria-label="Window end"></div>`)}
      ${row('24-hour clock', '', toggle('settings.clock24', s.clock24 !== false))}
      ${row('Empty the Done column each morning', 'Yesterday\'s finished tasks are removed from the Tasks tab at the start of each day. The day they were finished keeps the credit.', toggle('settings.autoClearDone', s.autoClearDone))}
      ${row('Target focus hours a day', 'A full day at target is what the scale is drawn against. It is a reference, not the bar you are judged by.', num('settings.targets.hours', s.targets.hours, 1, 16, 0.5))}
      ${row('Target tasks a day', '', num('settings.targets.tasks', s.targets.tasks, 0, 30))}
      ${row('Currency', 'Three-letter code, used in Subscriptions.', text('settings.currency', s.currency, 'maxlength="3" style="width:96px;text-transform:uppercase"'))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">How XP is paid</span><button class="btn sm ghost" data-act="set.xpReset">Reset to defaults</button></div>
      ${xpRow('perHour', 'Per focus hour', 'Deep activities earn this in full, Upkeep half, Tracked a token 15%. Back-to-back blocks multiply it up to 3×. A deep block pays by its focus rating: 5/5 in full, 4/5 80%, and so on. One not rated yet pays as a 3/5.', 0, 100)}
      ${xpRow('habit', 'Per habit checked', '', 0, 100)}
      ${xpRow('task', 'Per task completed', '', 0, 100)}
      ${xpRow('efficiency', 'Efficiency bonus (max)', 'Scaled by the average focus rating of your sessions.', 0, 100)}
      ${xpRow('sweep', 'Clean sweep', 'Paid when every habit due that day is done: a full set is worth more than its parts, because the one you skip is always the same one.', 0, 200)}
      ${xpRow('sweepStep', 'Sweep chain bonus per day', `Added for each consecutive clean sweep, up to the cap below.`, 0, 50)}
      ${xpRow('sweepCap', 'Sweep bonus cap', '', 0, 500)}
      ${xpRow('goal', 'Per main goal written', 'For writing your main goals out each day.', 0, 50)}
      ${xpRow('goalCap', 'Main goals that count', 'How many goals a day can earn XP. You can still write as many as you like.', 0, 50)}
      ${xpRow('log', 'Per logbook entry', 'Sleep, session ratings, efficacy and the debrief: paid for being written down, never for the value entered.', 0, 50)}
      ${xpRow('socialFreeMins', 'Social media: free minutes', 'A short check is not the problem; hours are.', 0, 600)}
      ${xpRow('socialPerMin', 'Social media: XP lost per minute over', '', 0, 5, 0.1)}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Weekly check-in categories</span></div>
      <div class="field"><textarea class="input" data-change="set.ratings" aria-label="Weekly check-in categories">${esc(s.ratings.join('\n'))}</textarea><div class="hint">One per line. These are the things you rate 1-5 on the Review tab each week.</div></div>
    </section>`;
}
function gameHtml() {
  const s = set(), st = S(), g = st.game, c = g.campaign, lv = E.levelState();
  const info = E.shadowInfo(today());
  const lvRow = (k, label, hint, min, max) => row(label, hint, num('settings.level.' + k, s.level[k], min, max));
  return `<section class="card"><div class="card-h"><span class="eyebrow">Parts of the game</span></div>
      ${row(`The rival (${esc(s.labels.shadow)})`, 'A daily target built from your own recent performance, and a win or loss when the day closes.', toggle('settings.modules.shadow', s.modules.shadow))}
      ${row('Missions and execution', 'Declare what today is for; be scored on how much of it you kept.', toggle('settings.modules.mission', s.modules.mission))}
      ${row('Level and rank', 'A level from 1 to 100 that only builds up, shown at the top of every page, with your ranks as bands of levels.', toggle('settings.modules.rank', s.modules.rank))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Names</span></div>
      ${row('The rival is called', '', text('settings.labels.shadow', s.labels.shadow, 'maxlength="30"'))}
      ${row('The start button says', '', text('settings.labels.lockIn', s.labels.lockIn, 'maxlength="24"'))}
      ${row('The mission panel is titled', '', text('settings.labels.mission', s.labels.mission, 'maxlength="30"'))}
      ${row('Rank is called', '', text('settings.labels.rank', s.labels.rank, 'maxlength="20"'))}
      <div class="set-row" style="align-items:flex-start"><div class="grow"><div class="set-t">Ranks</div><div class="hint">Each rank is a band of levels: give it a colour, a name and the level it begins at. The first always begins at level 1. You are level ${lv.level}, ${esc(lv.rank.cur.name)}.</div></div>
        <div class="set-c col" style="gap:6px">${[...s.ranks].map((r, i) => `<div class="row"><input type="color" class="input" value="${safeColor(r.color, '#9AA7B4')}" data-change="set.rank" data-i="${i}" data-k="color" style="width:42px;flex:none;padding:3px" title="This rank's colour" aria-label="Rank colour"><input class="input" value="${esc(r.name)}" data-change="set.rank" data-i="${i}" data-k="name" maxlength="24" aria-label="Rank name"><span class="tiny dim">from level</span><input class="input" type="number" value="${r.lv}" min="1" max="100" data-change="set.rank" data-i="${i}" data-k="lv" style="width:76px" ${i === 0 ? 'disabled' : ''} aria-label="Begins at level">
            <button class="icon-btn sm" data-act="set.rankDel" data-i="${i}" ${s.ranks.length <= 2 || i === 0 ? 'disabled' : ''} aria-label="Remove rank">${icon('x')}</button></div>`).join('')}
          <div class="row"><button class="btn sm" data-act="set.rankAdd">${icon('plus')} Add rank</button><button class="btn sm ghost" data-act="set.rankReset">Reset</button></div></div></div>
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">What earns level XP</span><button class="btn sm ghost" data-act="set.levelReset">Reset to defaults</button></div>
      <p class="hint" style="margin-bottom:4px">Your level is worked out from your whole history with these values, so changing one changes the total straight away. Each value is what it pays at level 1; at level ${lv.level} everything pays x${lv.gain.toFixed(2)}. Set anything to 0 to leave it out. Day XP against ${esc(s.labels.shadow)} is separate and has its own values under Day & scoring.</p>
      ${lvRow('mission', 'A completed mission', 'Shared out by weight: the critical objective is worth half, the primaries 35%, the fallback 15%. Each one pays as you tick it.', 0, 1000)}
      ${lvRow('habits50', 'Half your habits done', 'At least 50% of the habits due that day.', 0, 500)}
      ${lvRow('habits80', 'Most of your habits done', 'At least 80%. This replaces the amount above, it is not added to it.', 0, 500)}
      ${lvRow('habits100', 'Every habit done', 'All of them. Replaces the two above.', 0, 500)}
      ${row('A habit with its own level XP', 'Open a habit and set "Level XP when done". It pays that every time, on top of the share above.', '<button class="btn sm" data-act="nav.go" data-tab="habits">Open habits</button>')}
      ${lvRow('deepHour', 'Per hour of deep work', 'Deep activities only. Counted to the minute.', 0, 200)}
      ${lvRow('deepCap', 'Deep hours counted a day', 'Hours past this earn nothing more.', 1, 24)}
      ${lvRow('milestone', 'A milestone cleared', 'On the Goals tab. It pays on the day you clear it.', 0, 2000)}
      ${lvRow('goal', 'A whole goal finished', 'Added when its last milestone is cleared.', 0, 5000)}
      ${lvRow('win', 'Winning the day', `Beating ${esc(s.labels.shadow)}.`, 0, 1000)}
      ${lvRow('loss', 'Losing the day', 'Taken away. Rest days cost nothing.', 0, 1000)}
      ${lvRow('task', 'Per task completed', 'Off at 0.', 0, 200)}
      ${row('Levels are never lost', 'With this on, a lost day costs level XP but cannot drop you below the start of a level you have reached.', toggle('settings.level.keepLevel', s.level.keepLevel))}
      ${row('Earnings grow as you level', `Levels cost more as you climb: 150 level XP for the first, 3,580 for the last, ${E.levelStart(100).toLocaleString()} in all. So what you earn grows too. At 0% nothing grows and the top takes many years. At 100% every level takes equally long. At 50%, with the values above, an ordinary day gets you to level 100 in about two years.`, range('settings.level.growth', s.level.growth, 0, 100, '%'))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">${esc(s.labels.shadow)}</span><span class="tiny dim">today's bar: ${info.xp} XP</span></div>
      ${row('His edge', `How far ahead of your recent form he stays. He is rebuilt each morning from 60% of your 7-day average and 40% of your last day, plus this. He never asks for more than your best day of the last 30. <button class="btn sm ghost" data-act="home.shadowInfo" style="height:24px;padding:0 8px">See today's numbers</button>`, range('settings.shadow.edge', s.shadow.edge, 0, 25, '%'))}
      ${row('Voice', 'Direct is plain and to the point. Ruthless is harsh on purpose, so only pick it if that is what gets you moving. Silent removes his lines.', seg('settings.shadow.voice', [['cold', 'Direct'], ['harsh', 'Ruthless'], ['off', 'Silent']], s.shadow.voice))}
      <p class="hint" style="margin-top:12px">Every line he and the notifications can say is editable: Settings > Notifications > What they say.</p>
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Breaks</span></div>
      ${row('Challenge a break before it starts', 'Starting a break asks you to work 15 minutes first; either choice is recorded, and the count starts again each week. It does not ask within 30 minutes of a Deep block or a finished task, once your focus target is met, or for 45 minutes after you held the line.', seg('settings.breakCheck', [['always', 'Always'], ['campaign', 'During a campaign'], ['off', 'Off']], s.breakCheck || 'always'))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Rest days</span></div>
      ${row('Allowed in any 7 days', 'A rest day is not scored at all: no win or loss, and habit streaks freeze instead of breaking. The allowance is what stops it becoming an escape hatch.', num('settings.restPerWeek', s.restPerWeek, 0, 7))}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Campaign</span>${c.on ? `<span class="pill accent">Day ${Math.max(1, E.campaignDay())} of ${c.len}</span>` : ''}</div>
      <p class="hint" style="margin-bottom:12px">A campaign is a fixed-length push. While it runs the whole dashboard switches to the red tactical theme, and the win-loss record counts from its first day. Ending it archives the result under Review.</p>
      ${row('Name', '', text('game.campaign.name', c.name, 'maxlength="30"'))}
      ${c.on
        ? `${row('Started', 'Changing this restarts the scoreboard from the new date.', `<input class="input" type="date" value="${c.start}" max="${today()}" data-change="set.campStart" aria-label="Campaign start">`)}
           ${row('Length (days)', '', num('game.campaign.len', c.len, 1, 730))}
           <div class="row" style="margin-top:14px"><button class="btn danger" data-act="campaign.conclude">${icon('crosshair')} Conclude campaign</button></div>`
        : `<form class="row wrap" data-campaign style="margin-top:8px;align-items:flex-end">
             <div class="field"><label>Start</label><input class="input" type="date" name="start" value="${today()}" max="${today()}" required></div>
             <div class="field"><label>Length (days)</label><input class="input" type="number" name="len" value="${c.len}" min="1" max="730" style="width:110px" required></div>
             <button class="btn primary" type="submit">${icon('crosshair')} Start campaign</button></form>`}
    </section>`;
}
function notifyHtml() {
  const s = set(), n = s.notify, ps = pushState();
  const stateCopy = {
    subscribed: ['good', 'On, including when the app is closed.'],
    granted: ['warn', 'On while the app is open. To get them with the app closed, set up sync and sign in: then tap Enable again.'],
    default: ['', 'Off. Turn them on with the button.'],
    denied: ['bad', 'Blocked in the browser. Allow notifications for this site in your browser or system settings, then come back.'],
    'needs-install': ['warn', 'On iPhone and iPad, install the app first: Share > Add to Home Screen, then open it from the home screen.'],
    unsupported: ['bad', 'This browser does not support notifications.']
  }[ps];
  return `<section class="card"><div class="card-h"><span class="eyebrow">This device</span></div>
      <div class="notice ${stateCopy[0]}">${icon(ps === 'subscribed' || ps === 'granted' ? 'bell' : 'bellOff')} ${stateCopy[1]}</div>
      <div class="row wrap" style="margin-top:12px"><button class="btn primary" data-act="set.notifyEnable">${icon('bell')} ${ps === 'subscribed' ? 'Re-register this device' : 'Enable notifications'}</button>
        <button class="btn" data-act="set.notifyTest">Send a test</button></div>
      ${ps === 'subscribed' ? (() => { const p = planStatus(), at = t => fmtClock(t, S().settings.clock24 !== false);
        return `<div class="notice ${p.error ? 'bad' : ''}" style="margin-top:12px">${icon(p.error ? 'help' : 'check')} <span>${p.error ? `The day's reminders could not be scheduled: ${esc(p.error)}`
          : p.at ? `Scheduled at ${at(p.at)}: ${p.count} for the rest of today${p.next ? `, the next one at ${at(p.next)}` : ''}. They arrive with the app closed.` : 'Reminders have not been scheduled yet in this session.'}
          <button class="btn sm" data-act="set.notifyPlan" style="margin-left:6px">Schedule again</button></span></div>`; })() : ''}
      <p class="hint" style="margin-top:10px">Each device is enabled separately. Works in Chrome, Edge and Firefox on Windows, macOS and Android; in Safari on macOS 13 or later; and on iPhone/iPad (iOS 16.4+) once installed to the home screen.</p>
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">What to send</span></div>
      ${row('Nothing is running', `From ${esc(s.labels.shadow)}, when nothing has run for a while inside your window. Further apart as your focus hours add up, none once you reach your target, and at most five a day.`, seg('settings.notify.idle', [['off', 'Off'], ['campaign', 'Campaign only'], ['always', 'Always']], n.idle))}
      ${row('…when little is done, every (minutes)', '', num('settings.nudgeMins', s.nudgeMins, 20, 240, 5))}
      ${row('When he passes you', 'Once a day, at the moment his pace overtakes your XP.', toggle('settings.notify.overtake', n.overtake))}
      ${row('When you pull ahead', 'Once a day, the first time you pass his pace.', toggle('settings.notify.ahead', n.ahead !== false))}
      ${row('Records, levels and the month', 'A new personal best, a level or rank gained, and how the month ended.', toggle('settings.notify.records', n.records !== false))}
      ${row('Habits still open', '', `<div class="row">${toggle('settings.notify.habits', n.habits)}<input class="input" type="time" value="${esc(n.habitsAt)}" data-change="set.text" data-path="settings.notify.habitsAt" aria-label="Habit reminder time"></div>`)}
      ${row('Morning brief', `Opens at this time, or the first time you open the app in the two hours after it. If no mission is set three hours later, you get a reminder. ${n.briefAt ? 'Clear the time to go back to the start of your window.' : 'It follows the start of your window until you pick a time.'}`,
        `<div class="row">${toggle('settings.notify.brief', n.brief)}<input class="input" type="time" value="${minToHm(E.briefMin())}" data-change="set.time" data-path="settings.notify.briefAt" aria-label="Morning brief time"></div>`)}
      ${row('Night debrief', `Opens at this time. ${n.debriefAt ? 'Clear the time to go back to 30 minutes before your window closes.' : 'It stays 30 minutes before your window closes until you pick a time.'}`,
        `<div class="row">${toggle('settings.notify.debrief', n.debrief)}<input class="input" type="time" value="${minToHm(E.debriefMin())}" data-change="set.time" data-path="settings.notify.debriefAt" aria-label="Night debrief time"></div>`)}
      ${row('Subscription payments', 'The day before, at 10:00.', toggle('settings.notify.subs', n.subs))}
      ${row('Pomodoro alerts', 'When a block or a break ends.', toggle('settings.notify.pomo', n.pomo !== false))}
      ${row('Running timer', 'Keeps a notification showing what is running and for how long. It refreshes about once a minute and cannot tick live.', toggle('settings.notify.timer', n.timer))}
    </section>
    ${linesHtml()}`;
}
const linesOpen = new Set();
function linesHtml() {
  const s = set(), reg = s.shadow.voice === 'harsh' ? 'harsh' : 'cold';
  return `<section class="card"><div class="card-h"><span class="eyebrow">What they say</span>
      <button class="btn sm ghost" data-act="set.linesReset">Use the built-in lines everywhere</button></div>
    <p class="hint" style="margin-bottom:6px">Every line that ${esc(s.labels.shadow)} and the notifications can say, by situation. One line per row. One is picked at random each time. Edit a box to replace the built-in lines for that situation with your own.${s.shadow.voice === 'off' ? ' The voice is set to Silent in Settings > Game, so none of these are used right now.' : ''}</p>
    ${E.VOICE_KINDS.map(([k, title, hint]) => {
      const custom = (s.lines || {})[k], mine = !!(custom && custom.length), lines = mine ? custom : E.voicePreset(reg, k);
      return `<details class="lines" data-k="${k}" ${linesOpen.has(k) ? 'open' : ''}><summary><span class="grow"><b>${title}</b><span class="hint">${hint}</span></span>
          <span class="pill ${mine ? 'accent' : ''}">${mine ? 'Your lines: ' + custom.length : 'Built-in: ' + lines.length}</span></summary>
        <textarea class="input" data-change="set.lines" data-k="${k}" rows="${Math.min(12, lines.length + 2)}" maxlength="6000" aria-label="${title}">${esc(lines.join('\n'))}</textarea>
        ${mine ? `<button class="btn sm ghost" data-act="set.linesClear" data-k="${k}">Back to the built-in lines</button>` : ''}</details>`;
    }).join('')}
  </section>`;
}
function syncHtml() {
  const sy = Sync.status(), mc = Sync.manualConfig();
  const when = sy.lastSync ? fmtClock(sy.lastSync, S().settings.clock24 !== false) : 'not yet';
  return `<section class="card"><div class="card-h"><span class="eyebrow">Where your data lives</span></div>
      <div class="notice">${icon('shield')} Everything is stored in this browser, on this device. Nothing is sent anywhere unless you turn on sync below.</div>
      <p class="hint" style="margin-top:10px">Sync is optional. It keeps your phone and computer in step and lets notifications arrive with the app closed. It uses <b>your own</b> free Supabase project, behind your own login: the setup guide walks through it in about ten minutes.</p>
    </section>
    ${sy.signedIn ? `<section class="card"><div class="card-h"><span class="eyebrow">Account</span><span class="pill ${sy.state === 'error' ? 'bad' : sy.state === 'idle' ? 'good' : ''}">${{ idle: 'Synced', syncing: 'Syncing…', error: 'Problem', offline: 'Offline', off: 'Off' }[sy.state]}</span></div>
        ${row('Signed in as', `Last synced: ${when}${sy.error ? ' · ' + esc(sy.error) : ''}`, `<b>${esc(sy.email)}</b>`)}
        ${row('Your profile', 'Your username and picture, shown in the sidebar.', `<button class="btn" data-act="profile.open">${S().profile.username ? esc(S().profile.username) : 'Add your username'}</button>`)}
        <div class="row wrap" style="margin-top:12px"><button class="btn" data-act="sync.now">${icon('refresh')} Sync now</button><button class="btn" data-act="sync.password">Change password</button><button class="btn danger" data-act="sync.signOut">Sign out</button></div>
        <p class="hint" style="margin-top:10px">Signing out leaves the data on this device untouched.</p></section>
      <section class="card"><div class="card-h"><span class="eyebrow">If your devices show different things</span></div>
        <p class="hint" style="margin-bottom:12px">Devices signed in to the same account stay the same by themselves. If one ever ends up with the wrong dashboard, pick the right copy here.</p>
        ${row('This device has the right one', 'Sends this dashboard to your account. Every other device takes it on.', `<button class="btn" data-act="sync.useLocal">Use this device's everywhere</button>`)}
        ${row('Another device has the right one', 'Replaces what is on this device with the dashboard in your account.', `<button class="btn" data-act="sync.useRemote">Load my account's here</button>`)}
      </section>`
    : `${sy.lost ? `<div class="notice bad" style="margin-bottom:var(--gap)">${icon('cloudOff')} <span>You were signed out. Changes made on this device since then are only here, not in your account. Sign in below and they are combined with your account's copy.</span></div>` : ''}
      <section class="card"><div class="card-h"><span class="eyebrow">1 · Your Supabase project</span></div>
        <p class="hint" style="margin-bottom:10px">If you added <span class="mono">SUPABASE_URL</span> and <span class="mono">SUPABASE_ANON_KEY</span> to your Netlify site, leave these blank: the site already knows them. Otherwise paste them here (per device).</p>
        <form data-synccfg class="form-row"><div class="field"><label>Project URL</label><input class="input" name="url" value="${esc(mc.url)}" placeholder="https://xxxx.supabase.co" autocomplete="off"></div>
          <div class="field"><label>Publishable (anon) key</label><input class="input" name="key" value="${esc(mc.key)}" autocomplete="off" placeholder="sb_publishable_… or eyJ…"></div>
          <div class="field" style="justify-content:flex-end"><button class="btn" type="submit">Save</button></div></form>
        <p class="hint" style="margin-top:8px">This key is designed to be public. Never paste the <b>service role / secret</b> key into a browser: that one belongs only in Netlify's environment variables.</p></section>
      <section class="card"><div class="card-h"><span class="eyebrow">2 · Sign in</span></div>
        <form data-signin class="form-row"><div class="field"><label>Email</label><input class="input" type="email" name="email" autocomplete="username" required></div>
          <div class="field"><label>Password</label><input class="input" type="password" name="password" autocomplete="current-password" minlength="8" required></div></form>
        <div class="row wrap" style="margin-top:12px"><button class="btn primary" data-act="sync.signIn">Sign in</button><button class="btn" data-act="sync.signUp">Create account</button><button class="btn ghost" data-act="sync.forgot">Forgot password</button></div>
        <p class="hint" style="margin-top:10px">On first sign-in this device's data is merged with whatever is already in your account: nothing is overwritten.</p></section>`}`;
}
/* Before one copy replaces the other, say what would be lost and offer to keep both. */
async function replaceCheck(which) {
  let diff;
  try { diff = await Sync.compare(); } catch (e) { toast('Could not reach your account', e.message, { kind: 'bad', ms: 8000 }); return; }
  const lose = which === 'remote' ? diff.localOnly : diff.remoteOnly, n = Points.total(lose);
  const where = which === 'remote' ? 'this device' : 'your account';
  const run = () => (which === 'remote'
    ? busy(() => Sync.useAccountCopy(), "This device now has your account's dashboard")
    : busy(() => Sync.useThisDevice(), 'Your account now has this dashboard'));
  if (!n) {
    if (await confirmDialog(which === 'remote'
      ? { title: "Load your account's dashboard here?", body: "Everything on this device is also in your account, so nothing is lost. A restore point of this device's copy is kept.", ok: 'Load it' }
      : { title: "Use this device's dashboard everywhere?", body: 'Everything in your account is also on this device, so nothing is lost. Other devices take it on the next time they sync.', ok: 'Use this one' })) run();
    return;
  }
  const m = openModal({
    title: which === 'remote' ? "Load your account's dashboard here?" : "Use this device's dashboard everywhere?",
    cancel: 'Cancel',
    body: `<div class="notice bad">${icon('help')} <span>${esc(where.charAt(0).toUpperCase() + where.slice(1))} has ${esc(Points.describe(lose))} that ${which === 'remote' ? 'your account does not' : 'this device does not'}. ${which === 'remote' ? 'Loading would remove them from this device.' : 'Sending this copy would remove them from your account.'}</span></div>
      <p class="muted">Combine both keeps everything from each copy. A restore point is kept either way, under Settings > Data.</p>`,
    footer: `<button type="button" class="btn danger" data-pick="replace">${which === 'remote' ? 'Load it anyway' : 'Send it anyway'}</button>
      <button type="button" class="btn primary" data-pick="combine">Combine both</button>`,
    onMount: el => el.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => { m.close(); if (b.dataset.pick === 'combine') runAction('sync.combine'); else run(); }))
  });
}
const pointWhen = at => `${new Date(at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} ${fmtClock(at, S().settings.clock24 !== false)}`;
let pointsCache = null;
function pointsHtml() {
  if (!pointsCache) { Points.list().then(l => { pointsCache = l; refresh(); }); return '<div class="empty" style="padding:8px 0">Loading.</div>'; }
  if (!pointsCache.length) return '<div class="empty" style="padding:8px 0">None yet. The first is kept the next time a day starts.</div>';
  return `<div class="list">${pointsCache.map(p => `<div class="li restore-pt"><div class="grow"><b>${esc(pointWhen(p.at))}</b>
      <div class="tiny dim">${esc(p.reason === 'daily' ? 'Start of the day' : p.reason)} · ${esc(Points.describe(p.counts))}</div></div>
      <button class="btn sm" data-act="data.restorePoint" data-id="${esc(p.id)}">Restore</button></div>`).join('')}</div>`;
}
function dataHtml() {
  const hasV4 = (() => { try { return !!localStorage.getItem('commandCenterV2'); } catch { return false; } })();
  let size = 0; try { size = (localStorage.getItem(LS_KEY) || '').length; } catch { /* ignore */ }
  return `<section class="card"><div class="card-h"><span class="eyebrow">Restore points</span><span class="tiny dim">kept on this device</span></div>
      ${pointsHtml()}</section>
    <section class="card"><div class="card-h"><span class="eyebrow">Backup</span><span class="tiny dim">${(size / 1024).toFixed(0)} KB stored on this device</span></div>
      ${row('Export', 'Downloads everything as one JSON file, including gym history and transactions stored on this device. Keep it somewhere safe: it is the whole dashboard.', `<button class="btn" data-act="data.export">${icon('download')} Export backup</button>`)}
      ${row('Import', 'Replaces what is on this device with a backup file.', `<label class="btn">${icon('upload')} Import backup<input type="file" accept="application/json,.json" data-change="data.import" hidden></label>`)}
      ${hasV4 ? row('Bring over v4 data', 'A version 4 dashboard was found in this browser. Imports its activities and sessions, habits and history, board, goals, subscriptions and journal. The scoreboard starts fresh.', `<button class="btn" data-act="data.importV4">Import from v4</button>`) : ''}
    </section>
    <section class="card"><div class="card-h"><span class="eyebrow">Start over</span></div>
      ${row('Erase everything on this device', 'Deletes the dashboard from this browser. If sync is on, sign out first or the cloud copy will come straight back.', `<button class="btn danger" data-act="data.erase">${icon('trash')} Erase</button>`)}
    </section>`;
}
function aboutHtml() {
  return `<section class="card"><div class="card-h"><span class="eyebrow">About</span><span class="pill">v${APP_VERSION}</span></div>
      <p class="muted">A private, self-hosted personal dashboard. No accounts unless you add your own, no analytics, no third-party scripts, no tracking.</p>
      <div class="row wrap" style="margin-top:14px"><button class="btn" data-act="help.shortcuts">Keyboard shortcuts</button><button class="btn" data-act="set.replayOnboarding">Run the welcome setup again</button></div>
      <p class="hint" style="margin-top:14px">Setup and usage guide: <span class="mono">HOW-TO-USE.md</span> in the project repository. Open source under the MIT licence.</p></section>`;
}

/* ── v4 → v5 import ── */
function importV4() {
  let old; try { old = JSON.parse(localStorage.getItem('commandCenterV2') || 'null'); } catch { old = null; }
  if (!old) { toast('No v4 data found on this device', '', { kind: 'bad' }); return; }
  const st = S(), w = old.war || {};
  const tierMap = { high: 'deep', medium: 'upkeep', low: 'tracked' };
  const ESC = /eat|food|meal|snack|lunch|dinner|breakfast|nap|sleep|rest|doom|scroll|social/i;
  st.activities = (old.activities || []).map(a => {
    const esc_ = a.isEscape === true || (a.isEscape === undefined && ESC.test(a.name || ''));
    return { id: String(a.id), name: a.name, emoji: a.emoji || '', color: safeColor(a.color, '#6FB1F0'), weight: esc_ ? 'tracked' : (tierMap[a.weight] || 'upkeep'), isEscape: esc_, isRunning: false, lastStart: 0,
      sessions: (a.sessions || []).filter(s => s && s.start && s.dur > 0).map(s => ({ date: s.date, start: s.start, end: s.end || s.start + s.dur, dur: s.dur, eff: s.eff == null ? null : clamp(+s.eff, 0, 1), ...(s.manual ? { manual: true } : {}) })) };
  });
  st.habits = (old.habits || []).map(h => ({ id: String(h.id), name: h.name, emoji: h.emoji || '', difficulty: E.HABIT_DIFF[h.difficulty] ? h.difficulty : 'easy', schedule: h.schedule || { type: 'daily' }, color: safeColor(h.color, '#F0A44B'), startDate: h.startDate || today(), history: { ...(h.history || {}) } }));
  st.tags = (old.tags || []).map(t => ({ id: String(t.id), name: t.name, color: safeColor(t.color, '#8B7CF6'), activityId: (st.activities.find(a => a.name.toLowerCase() === String(t.name).toLowerCase()) || {}).id || null }));
  const colMap = { today: 'today', a48: 'soon', bweek: 'week', csomeday: 'someday', dwaiting: 'waiting', reminder: 'someday', done: 'done' };
  st.columns = deepClone(defaultState().columns);
  st.cards = {}; st.columns.forEach(c => { st.cards[c.id] = []; });
  Object.keys(old.cards || {}).forEach(col => (old.cards[col] || []).forEach(c => {
    const dest = colMap[col] || 'someday';
    st.cards[dest].push({ id: String(c.id), text: c.text || '', tagId: c.tagId ? String(c.tagId) : null, est: c.timeEstimate ? +c.timeEstimate : null, deadline: c.deadline || null, notes: '', subs: [], ...(dest === 'done' ? { doneAt: c.doneAt && c.doneAt > '2001' ? c.doneAt : addDays(today(), -31) } : {}) });
  }));
  st.goals = (old.goals || []).map(g => ({ id: String(g.id), name: g.name, deadline: g.deadline || null, color: safeColor(g.color, '#E0B25A'), milestones: (g.milestones || []).map(m => ({ id: String(m.id || uid()), name: m.name, done: !!m.done, tasks: (m.tasks || []).map(t => ({ id: String(t.id || uid()), name: t.name, done: !!t.done })) })) }));
  st.subs = (old.subs || []).map(s => ({ id: String(s.id), name: s.name, amount: +s.amount || 0, currency: s.currency || st.settings.currency, cycle: s.cycle || 'monthly', every: s.every || 30, anchor: s.anchor || today(), remind: s.remind !== false, active: s.active !== false, note: s.note || '', history: [] }));
  st.journal = { ...(old.journal || {}) };
  Object.keys(old.dailyProgress || {}).forEach(d => {
    const p = old.dailyProgress[d] || {}, day = st.days[d] || (st.days[d] = {});
    if (p.sleep > 0) day.sleep = { start: p.sleepStart || '', end: p.sleepEnd || '', hrs: +p.sleep };
    if (p.emojis && p.emojis.length) day.emojis = p.emojis.slice(0, 6);
  });
  if (old.window) st.settings.window = { start: old.window.start || '07:00', end: old.window.end === '23:59' ? '23:59' : (old.window.end || '23:00') };
  if (w.targetHours) st.settings.targets.hours = w.targetHours;
  if (w.targetTasks) st.settings.targets.tasks = w.targetTasks;
  Object.keys(w.missions || {}).forEach(d => { if (d >= today()) st.game.missions[d] = w.missions[d]; });
  st.game.holds = w.holds || 0; st.game.folds = w.folds || 0;
  st.game.days = {}; st.game.start = today(); st.lastActiveDay = today();
  E.invalidate(); save();
  toast('v4 data imported', `${st.activities.length} activities, ${st.habits.length} habits, ${Object.values(st.cards).reduce((n, l) => n + l.length, 0)} tasks. The scoreboard starts fresh today.`, { kind: 'good', ms: 9000 });
}

async function concludeCampaign() {
  const s = E.campaignStats(), c = S().game.campaign;
  if (!(await confirmDialog({ title: `Conclude ${c.name}?`, ok: 'Conclude', body: `${s.w}-${s.l} over ${s.days} scored days · ${s.execAvg}% execution · ${s.hours}h focused. It is archived under Review, the red theme lifts, and a fresh scoreboard starts today.` }))) return;
  const verdict = E.concludeCampaign();
  toast(`Campaign archived: ${verdict}`, `${s.w}-${s.l} · ${s.execAvg}% execution · ${s.hours}h.`, { kind: verdict === 'Victory' ? 'good' : '', ms: 12000 });
}
function newPasswordModal() {
  openModal({ title: 'Choose a new password', submit: 'Set password',
    body: `<div class="field"><label>New password (8+ characters)</label><input class="input" type="password" name="p" minlength="8" autocomplete="new-password" required autofocus></div>`,
    onSubmit: d => { if (d.p.length < 8) return false; Sync.updatePassword(d.p).then(() => toast('Password updated', '', { kind: 'good' })).catch(e => toast('Could not update the password', e.message, { kind: 'bad' })); } });
}
const creds = () => { const f = document.querySelector('form[data-signin]'); return f ? { email: f.elements.email.value.trim(), password: f.elements.password.value } : null; };
const busy = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg, '', { kind: 'good' }); refresh(); return r; } catch (e) { toast('That did not work', e.message, { kind: 'bad', ms: 10000 }); } };

const view = {
  concludeCampaign, newPasswordModal,
  render() {
    const tab = TABS.some(t => t[0] === ui.settingsTab) ? ui.settingsTab : 'look';
    const body = { look: lookHtml, layout: layoutHtml, day: dayHtml, game: gameHtml, notify: notifyHtml, sync: syncHtml, data: dataHtml, about: aboutHtml }[tab]();
    return `<div class="view-h"><h2>Settings</h2></div>
      <div class="set-tabs" role="tablist">${TABS.map(([k, l]) => `<button class="${k === tab ? 'on' : ''}" role="tab" aria-selected="${k === tab}" data-act="set.tab" data-v="${k}">${l}</button>`).join('')}</div>
      <div class="settings">${body}</div>`;
  },
  mount(root) {
    const cf = root.querySelector('form[data-campaign]');
    if (cf) cf.addEventListener('submit', e => { e.preventDefault(); E.startCampaign({ name: S().game.campaign.name, start: cf.elements.start.value || today(), len: parseInt(cf.elements.len.value) || 60 }); toast(`${S().game.campaign.name} has begun`, 'The red theme is on until it ends.', { ms: 6000 }); });
    const sc = root.querySelector('form[data-synccfg]');
    if (sc) sc.addEventListener('submit', e => { e.preventDefault(); try { Sync.setManualConfig(sc.elements.url.value, sc.elements.key.value); toast('Saved', 'Now sign in or create an account below.', { kind: 'good' }); } catch (err) { toast('Check the URL', err.message, { kind: 'bad' }); } });
    root.querySelectorAll('details.lines').forEach(dt => dt.addEventListener('toggle', () => { dt.open ? linesOpen.add(dt.dataset.k) : linesOpen.delete(dt.dataset.k); }));
    const sf = root.querySelector('form[data-signin]');
    if (sf) sf.addEventListener('submit', e => { e.preventDefault(); root.querySelector('[data-act="sync.signIn"]').click(); });
  }
};
export default view;

registerActions({
  // the focus settings are written at the moment of the action, by their path in the live state
  'foc.mode': d => { S().settings.focus.mode = d.v === 'pomodoro' ? 'pomodoro' : 'open'; save(); },
  'foc.preset': d => { const fs = S().settings.focus; S().settings.focus = applyPreset(fs, d.v); save(); },
  'foc.num': (d, e, el) => {
    const v = wholeIn(el.value, +el.min, +el.max), fs = S().settings.focus;
    if (!isFinite(v) || !(d.k in fs)) return;
    S().settings.focus = applyPreset({ ...fs, [d.k]: v }, 'custom'); save();
  },
  'foc.steps': (d, e, el) => {
    const steps = parseSteps(el.value);
    if (steps.length) S().settings.focus.ladder.steps = steps;
    save(); refresh();
  },
  'set.tab': d => { ui.settingsTab = d.v; if (d.v === 'data') pointsCache = null; refresh(); window.scrollTo(0, 0); },
  'set.text': (d, e, el) => {
    let v = el.value;
    if (d.path === 'profile.name') v = v.trim().slice(0, 40) || 'Dashboard';
    if (d.path === 'settings.currency') v = v.trim().toUpperCase().slice(0, 3) || 'EUR';
    if (/labels\./.test(d.path)) v = v.trim() || getPath(d.path);
    setPath(d.path, v); save();
  },
  // Changing the hours can move where the day turns over. If that puts "today"
  // back onto a day that was already closed, it is opened again.
  'set.window': (d, e, el) => {
    if (!/^\d\d:\d\d$/.test(el.value)) return;
    const before = today();
    setPath(d.path, el.value); E.invalidate(); save();
    if (today() < before) E.reopenDay(today());
  },
  'set.notifyPlan': async () => { await replanNow(); refresh(); },
  'set.dial': (d, e, el) => { if (/^#[0-9a-fA-F]{6}$/.test(el.value)) { S().settings.dial[d.k] = el.value; save(); } },
  'set.dialPick': d => { S().settings.dial[d.k] = /^#[0-9a-fA-F]{6}$/.test(d.c || '') ? d.c : 'theme'; save(); },
  'set.dialReset': () => { S().settings.dial = { day: 'theme', rival: 'theme' }; save(); },
  // an optional time: emptied, it goes back to following the window
  'set.time': (d, e, el) => { setPath(d.path, /^\d\d:\d\d$/.test(el.value) ? el.value : null); E.invalidate(); save(); },
  'set.num': (d, e, el) => {
    // the focus timer's minutes (ladder breaks, grace) are whole numbers
    const v = /^settings\.focus\./.test(d.path) ? wholeIn(el.value, +el.min, +el.max) : clamp(parseFloat(el.value), +el.min, +el.max);
    if (!isFinite(v)) return;
    setPath(d.path, v); E.invalidate(); save();
  },
  'set.toggle': d => { setPath(d.path, !getPath(d.path)); E.invalidate(); save(); },
  'set.pick': d => { setPath(d.path, d.v); if (d.path === 'settings.motion') S().settings.reduceMotion = false; save(); },
  'set.soundTry': () => { fx.sound('tick', { force: true }); setTimeout(() => fx.sound('done', { force: true }), 420); setTimeout(() => fx.sound('win', { force: true }), 950); },
  'set.range': (d, e, el) => {                        // live preview while dragging; saved on release
    setPath(d.path, +el.value);
    const out = document.querySelector(`[data-out="${d.path}"]`); if (out) out.textContent = el.value + out.textContent.replace(/^[\d.]+/, '');
    applyTheme();
  },
  'set.rangeDone': () => { E.invalidate(); save(); },
  'set.accent': d => { set().accent = d.c; save(); },
  'set.accentCustom': (d, e, el) => { set().accent = safeColor(el.value); save(); },
  'set.bgFile': async (d, e, el) => {
    const file = el.files && el.files[0]; if (!file) return;
    try { await setBgMedia(file); set().bg.on = true; save(); toast('Background set', 'Tune dim, blur and panel opacity below.', { kind: 'good', ms: 4000 }); }
    catch (err) { toast('Could not use that file', err.message, { kind: 'bad' }); }
  },
  'set.bgClear': async () => { await clearBgImage(); set().bg.on = false; save(); },
  'set.tabMove': d => { const o = set().tabs.order, i = o.indexOf(d.tab), j = i + +d.d; if (i < 0 || j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; save(); },
  'set.tabShow': d => { const h = set().tabs.hidden, i = h.indexOf(d.tab); if (i >= 0) h.splice(i, 1); else h.push(d.tab); save(); },
  'set.xpReset': () => { set().xp = { ...DEFAULT_XP }; E.invalidate(); save(); },
  'set.ratings': (d, e, el) => { const list = el.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 10); if (list.length) { set().ratings = list; save(); } },
  'set.rank': (d, e, el) => {
    const r = set().ranks[+d.i]; if (!r) return;
    if (d.k === 'color') r.color = safeColor(el.value, r.color); else if (d.k === 'name') r.name = el.value.trim() || r.name; else r.lv = clamp(parseInt(el.value) || 1, 1, 100);
    set().ranks.sort((a, b) => a.lv - b.lv); set().ranks[0].lv = 1;
    E.invalidate(); save();
  },
  'set.rankAdd': () => { const r = set().ranks, top = r[r.length - 1]; r.push({ lv: Math.min(100, top.lv + Math.max(1, Math.round((100 - top.lv) / 2))), at: (top.at || 0) + 100, name: 'New rank', color: top.color || '#9AA7B4' }); E.invalidate(); save(); },
  'set.rankDel': d => { set().ranks.splice(+d.i, 1); E.invalidate(); save(); },
  'set.levelReset': () => { set().level = { ...DEFAULT_LEVEL }; E.invalidate(); save(); },
  'set.rankReset': () => { set().ranks = deepClone(DEFAULT_RANKS); E.invalidate(); save(); },
  'set.campStart': (d, e, el) => { if (!el.value || el.value > today()) return; const c = S().game.campaign; E.startCampaign({ name: c.name, start: el.value, len: c.len }); },
  'set.lines': (d, e, el) => {
    const s = set(), list = el.value.split('\n').map(x => x.trim().slice(0, 240)).filter(Boolean).slice(0, 60);
    const builtIn = E.voicePreset(s.shadow.voice === 'harsh' ? 'harsh' : 'cold', d.k);
    if (!s.lines) s.lines = {};
    if (!list.length || list.join('\n') === builtIn.join('\n')) delete s.lines[d.k]; else s.lines[d.k] = list;
    save();
  },
  'set.linesClear': d => { if (set().lines) delete set().lines[d.k]; save(); },
  'set.linesReset': async () => { if (await confirmDialog({ title: 'Go back to the built-in lines?', body: 'Your own lines for every situation are removed.', ok: 'Reset', danger: true })) { set().lines = {}; save(); } },
  'set.notifyEnable': async () => { await enableNotifications(); refresh(); },
  'set.notifyTest': () => testNotification(),
  'set.replayOnboarding': () => { S().profile.onboarded = false; saveQuiet(); location.reload(); },
  'sync.signIn': () => { const c = creds(); if (!c || !c.email || !c.password) { toast('Enter your email and password'); return; } busy(() => Sync.signIn(c.email, c.password), 'Signed in: sync is on'); },
  'sync.signUp': () => {
    const c = creds(); if (!c || !c.email || c.password.length < 8) { toast('Enter an email and a password of 8+ characters'); return; }
    busy(async () => { const inNow = await Sync.signUp(c.email, c.password); toast(inNow ? 'Account created: sync is on' : 'Check your inbox', inNow ? '' : 'Confirm your email address from the message Supabase just sent, then sign in here.', { kind: 'good', ms: 12000 }); });
  },
  'sync.forgot': () => { const c = creds(); if (!c || !c.email) { toast('Type your email address first'); return; } busy(() => Sync.resetPassword(c.email), 'Reset link sent: check your inbox'); },
  'sync.signOut': () => busy(() => Sync.signOut(), 'Signed out'),
  'sync.now': () => busy(() => Sync.pushNow()),
  'sync.useLocal': () => replaceCheck('local'),
  'sync.useRemote': () => replaceCheck('remote'),
  'sync.combine': () => busy(() => Sync.combine(), 'Combined: both copies are kept, on every device'),
  'sync.password': newPasswordModal,
  'data.export': async () => {
    // gym history and transactions live outside the dashboard document, so they are added here
    const extras = { gym: await idbGet('gym'), fin: await idbGet('fin') };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...S(), _extras: extras }, null, 1)], { type: 'application/json' }));
    a.download = `dashboard-backup-${today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  'data.import': async (d, e, el) => {
    const file = el.files && el.files[0]; el.value = '';
    if (!file) return;
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('That file is too large to be a backup.');
      const doc = JSON.parse(await file.text());
      if (!doc || typeof doc !== 'object' || doc.v !== 5 || !doc.settings || !doc.game) throw new Error('This is not a version 5 backup file.');
      if (!(await confirmDialog({ title: 'Replace this device\'s data?', body: `The backup “${(doc.profile && doc.profile.name) || 'Dashboard'}” replaces everything currently here.`, ok: 'Replace', danger: true }))) return;
      await Points.keep('Before importing a backup'); pointsCache = null;
      const extras = doc._extras || null; delete doc._extras;
      const next = normalize(doc); next._rev = Math.max(next._rev || 0, S()._rev || 0) + 1; next._at = Date.now();
      replaceState(next, 'replace');
      if (extras) { for (const k of ['gym', 'fin']) { if (extras[k] && typeof extras[k] === 'object') await idbSet(k, extras[k]); } }
      toast('Backup imported', extras ? 'Reload the page to see the gym and finance data it carried.' : '', { kind: 'good', ms: extras ? 9000 : 5000 });
    } catch (err) { toast('Import failed', err.message, { kind: 'bad', ms: 9000 }); }
  },
  'data.restorePoint': async d => {
    const p = await Points.get(d.id); if (!p) return;
    if (!(await confirmDialog({ title: `Bring back ${pointWhen(p.at)}?`, ok: 'Restore', body: `This device goes back to that copy: ${Points.describe(p.counts)}. A restore point of what is here now is kept first.${Sync.signedIn() ? " It is then combined with your account's copy, so nothing there is lost either." : ''}` }))) return;
    await Points.keep('Before restoring an earlier point'); pointsCache = null;
    const next = normalize(p.state); next._rev = Math.max(next._rev || 0, S()._rev || 0) + 1; next._at = Date.now();
    replaceState(next, 'replace');
    toast('Restored', `The dashboard is back to ${pointWhen(p.at)}.`, { kind: 'good', ms: 6000 });
  },
  'data.importV4': async () => { if (await confirmDialog({ title: 'Import from v4?', body: 'Activities, habits, the board, goals, subscriptions and the journal on this device are replaced with the v4 ones. Appearance settings are kept.', ok: 'Import' })) importV4(); },
  'data.erase': async () => {
    if (Sync.signedIn()) { toast('Sign out of sync first', 'Otherwise the cloud copy is restored immediately.', { kind: 'bad' }); return; }
    if (!(await confirmDialog({ title: 'Erase everything on this device?', body: 'This cannot be undone. Export a backup first if there is any chance you will want it.', ok: 'Erase everything', danger: true }))) return;
    await clearBgImage();
    try { localStorage.removeItem(LS_KEY); localStorage.removeItem('hq.v5.look'); localStorage.removeItem('hq.v5.mark'); } catch { /* ignore */ }
    location.hash = ''; location.reload();
  }
});
