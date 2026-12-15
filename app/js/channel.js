/* OPS CHANNEL: the rival speaks on a secure channel. channelHtml() is a pure
   string builder (tested in Node); startTyping() types lines this page has not
   shown yet. Nothing here touches the DOM at import. */
import { esc } from './util.js';
import { motion } from './fx.js';
import { S } from './store.js';
import * as E from './engine.js';

const seen = new Set();          // line keys already shown on this page: they never type again
const open = {};                 // where -> expanded, kept across redraws (the Home tick)
const key = l => `${l.at}|${l.kind}`;
const hm = at => { const d = new Date(at); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** The channel. `lines`: today's lines, oldest first. Collapsed shows only the line for `latestKind`. */
export function channelHtml({ lines, latestKind, expanded, name, where = '' }) {
  const cur = lines.find(l => l.kind === latestKind);
  const shown = expanded ? lines : cur ? [cur] : [];
  if (!shown.length) return '';
  const who = esc(String(name).toUpperCase());
  const row = l => `<div class="ops-l${l === cur ? '' : ' old'}"><span class="ops-t">${hm(l.at)}</span><span class="ops-who">${who}&gt;</span><span class="ops-x" data-k="${esc(key(l))}" data-text="${esc(l.text)}">${esc(l.text)}</span></div>`;
  return `<div class="ops" data-where="${esc(where)}" data-kind="${esc(latestKind)}"><div class="ops-scan" aria-hidden="true"></div>
    <div class="ops-bar"><span class="ops-sig" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="ops-name"><b>Secure channel</b> · ${esc(name)}</span>
      <button type="button" class="ops-more" data-act="channel.toggle" data-where="${esc(where)}" aria-expanded="${!!expanded}" aria-label="${expanded ? "Hide today's log" : "Show today's log"}">Encrypted</button></div>
    <div class="ops-log">${shown.map(row).join('')}</div></div>`;
}

/** The channel for a place on screen: today's line for `kind` (said once a day). '' when the rival's voice is off. */
export function channel(where, kind, name, vars) {
  if (S().settings.shadow.voice === 'off') return '';
  E.say(kind, vars);
  return channelHtml({ lines: E.todayLines(), latestKind: kind, expanded: !!open[where], name, where });
}

/** The rival's line for a place as plain text (for a window's header). Said once a day, as channel() does; '' when the voice is off. */
export function lineText(kind, vars) {
  return S().settings.shadow.voice === 'off' ? '' : E.say(kind, vars);
}

/** Expand or collapse a channel in place (only that node is redrawn, so a form around it keeps what was typed). */
export function toggle(btn, name) {
  const box = btn.closest('.ops');
  if (!box) return;
  const where = box.dataset.where;
  open[where] = !open[where];
  const host = box.parentElement, html = channelHtml({ lines: E.todayLines(), latestKind: box.dataset.kind, expanded: open[where], name, where });
  box.outerHTML = html;
  if (host && host.dataset.html !== undefined) host.dataset.html = html;     // Home's tick then leaves the new node (and its focus) alone
  const fresh = document.querySelector(`.ops[data-where="${CSS.escape(where)}"]`);
  if (fresh) { startTyping(fresh); fresh.querySelector('.ops-more').focus(); }
}

/** Types every line under `root` not shown before on this page; the cursor shows only while typing. */
export function startTyping(root) {
  if (!root) return;
  const still = motion() === 'off';
  root.querySelectorAll('.ops-x[data-k]').forEach(el => {
    const k = el.dataset.k;
    if (seen.has(k)) return;
    seen.add(k);                                  // marked at the start: a redraw mid-line shows it whole
    if (still) return;
    const text = el.dataset.text;
    let i = 0;
    el.textContent = '';
    el.classList.add('typing');
    const step = () => {
      if (!el.isConnected) return;
      el.textContent = text.slice(0, ++i);
      if (i < text.length) setTimeout(step, 30);
      else el.classList.remove('typing');
    };
    setTimeout(step, 30);
  });
}
