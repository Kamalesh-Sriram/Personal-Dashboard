/* Gym and finance arithmetic. No browser needed:  npm test  */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../app/js/gymcalc.js';
import * as F from '../app/js/fincalc.js';
import { parseCsv, parseAmount } from '../app/js/csv.js';

/* ── csv ── */
test('csv: quotes, doubled quotes, semicolons and a byte-order mark', () => {
  assert.deepEqual(parseCsv('﻿a,b\n"x, y","he said ""hi"""\n'), [['a', 'b'], ['x, y', 'he said "hi"']]);
  assert.deepEqual(parseCsv('a;b;c\r\n1;2;3'), [['a', 'b', 'c'], ['1', '2', '3']]);
});
test('amounts are read whichever way the bank writes them', () => {
  assert.equal(parseAmount('1.234,56'), 1234.56);
  assert.equal(parseAmount('1,234.56'), 1234.56);
  assert.equal(parseAmount('-12,5'), -12.5);
  assert.equal(parseAmount('€ 12.50'), 12.5);
  assert.equal(parseAmount('(12.50)'), -12.5);
  assert.equal(parseAmount(''), null);
});

/* ── gym ── */
const HEVY = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"
"Push","10 Nov 2026, 18:00","10 Nov 2026, 19:05","","Bench Press (Barbell)",,"",0,"warmup",40,10,,,
"Push","10 Nov 2026, 18:00","10 Nov 2026, 19:05","","Bench Press (Barbell)",,"",1,"normal",80,8,,,
"Push","10 Nov 2026, 18:00","10 Nov 2026, 19:05","","Bench Press (Barbell)",,"",2,"normal",80,7,,,
"Push","10 Nov 2026, 18:00","10 Nov 2026, 19:05","","Pull Up",,"",0,"normal",,9,,,
"Push","13 Nov 2026, 18:00","13 Nov 2026, 19:00","","Bench Press (Barbell)",,"",0,"normal",80,8,,,
"Push","13 Nov 2026, 18:00","13 Nov 2026, 19:00","","Bench Press (Barbell)",,"",1,"normal",80,8,,,`;

test('a Hevy export becomes workouts, warm-ups apart from working sets', () => {
  const { source, workouts } = G.fromCsv(HEVY);
  assert.equal(source, 'Hevy');
  assert.equal(workouts.length, 2);
  assert.equal(workouts[0].ex.length, 2);
  assert.equal(workouts[0].ex[0].sets.length, 3);
  assert.equal(G.setsOf(workouts[0]), 3);                       // the warm-up is not counted
  assert.equal(G.volumeOf(workouts[0]), 80 * 8 + 80 * 7);       // bodyweight pull-ups add no volume
  const bench = G.exercises(workouts).find(e => e.name.startsWith('Bench'));
  assert.equal(bench.sessions.length, 2);
  assert.ok(Math.abs(bench.best - 80 * (1 + 8 / 30)) < 0.01);
});
test('a Strong export is read too, in pounds if it says so', () => {
  const csv = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE,Weight Unit\n2026-11-10 18:00:00,Legs,1h 5m,Squat (Barbell),1,220,5,0,0,,,,lbs\n2026-11-10 18:00:00,Legs,1h 5m,Squat (Barbell),W,135,5,0,0,,,,lbs';
  const { source, workouts } = G.fromCsv(csv);
  assert.equal(source, 'Strong');
  assert.equal(workouts[0].end - workouts[0].start, 65 * 60000);
  assert.ok(Math.abs(workouts[0].ex[0].sets[0].kg - 99.79) < 0.01);
  assert.equal(workouts[0].ex[0].sets[1].t, 'warmup');
  assert.throws(() => G.fromCsv('a,b\n1,2'), /not a Hevy or Strong export/);
});
test('the next-session suggestion follows double progression', () => {
  const se = (ts, ...sets) => ({ ts, sets: sets.map(([kg, reps]) => ({ t: 'normal', kg, reps })) });
  // every set at the ceiling (usual 8, so 10): add weight
  let s = G.suggest([se(1, [80, 8], [80, 8]), se(2, [80, 9], [80, 8]), se(3, [80, 10], [80, 10])]);
  assert.equal(s.kind, 'add'); assert.equal(s.kg, 82.5);
  // short of it: one more rep on every set
  s = G.suggest([se(1, [80, 8], [80, 7]), se(2, [80, 8], [80, 8])]);
  assert.equal(s.kind, 'reps'); assert.equal(s.kg, 80); assert.equal(s.reps, 9);
  // three flat sessions: back off by a tenth, in plate steps
  s = G.suggest([se(1, [100, 5], [100, 5]), se(2, [100, 5], [100, 4]), se(3, [100, 5], [100, 4])]);
  assert.equal(s.kind, 'deload'); assert.equal(s.kg, 90);
  // no weight: a rep more
  s = G.suggest([se(1, [0, 9]), se(2, [0, 10])]);
  assert.equal(s.kind, 'reps'); assert.equal(s.reps, 11);
  assert.equal(G.suggest([]), null);
});
test('weeks and the summary count workouts where they fall', () => {
  const now = new Date(2026, 10, 15, 12).getTime(), w = d => ({ id: 'w' + d, title: 'x', start: new Date(2026, 10, d, 18).getTime(), end: 0, ex: [{ name: 'Row', tid: '', sets: [{ t: 'normal', kg: 50, reps: 10 }] }] });
  const list = [w(2), w(4), w(10), w(13)];
  const wk = G.weeks(list, 3, now);
  assert.deepEqual(wk.map(x => x.count), [0, 2, 2]);              // the weeks beginning Mon 26 Oct, 2 Nov and 9 Nov
  const sum = G.summary(list, now);
  assert.equal(sum.count30, 4); assert.equal(sum.vol30, 2000); assert.equal(sum.thisWeek, 2);
});

/* ── finance ── */
test('a Revolut statement: completed rows only, fees included, transfers recognised', () => {
  const csv = 'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nCARD_PAYMENT,Current,2026-11-03 10:00:00,2026-11-04 08:00:00,Albert Heijn,-23.45,0.00,EUR,COMPLETED,100\nCARD_PAYMENT,Current,2026-11-05 10:00:00,2026-11-05 11:00:00,Uber,-12.00,0.50,EUR,COMPLETED,87\nCARD_PAYMENT,Current,2026-11-05 10:00:00,,Declined shop,-99.00,0.00,EUR,DECLINED,87\nTOPUP,Current,2026-11-06 09:00:00,2026-11-06 09:00:00,Top-Up by *1234,200.00,0.00,EUR,COMPLETED,287';
  const { format, txs } = F.readStatement(csv);
  assert.equal(format, 'Revolut'); assert.equal(txs.length, 3);
  const ah = txs.find(t => t.n === 'Albert Heijn'), uber = txs.find(t => t.n === 'Uber'), top = txs.find(t => t.a > 0);
  assert.equal(ah.d, '2026-11-04'); assert.equal(ah.cat, 'groceries');
  assert.equal(uber.a, -12.5); assert.equal(uber.cat, 'transport');
  assert.equal(top.cat, 'transfer');
  const again = F.readStatement(csv).txs;
  assert.deepEqual(again.map(t => t.id), txs.map(t => t.id));     // importing twice gives the same ids
});
test('ABN AMRO: the TXT download has no header and hides the name in the description', () => {
  const txt = '123456789\tEUR\t20261103\t1000,00\t976,55\t20261103\t-23,45\tBEA, Betaalpas   Jumbo Delft,PAS123   NR:XY12, 03.11.26/12:01\n123456789\tEUR\t20261105\t976,55\t2976,55\t20261105\t2000,00\t/TRTP/SEPA OVERBOEKING/IBAN/NL00BANK0123456789/BIC/BANKNL2A/NAME/Werkgever BV/REMI/Salaris november/EREF/123';
  const { format, txs } = F.readStatement(txt);
  assert.equal(format, 'ABN AMRO');
  assert.equal(txs[0].n, 'Jumbo Delft'); assert.equal(txs[0].a, -23.45); assert.equal(txs[0].d, '2026-11-03'); assert.equal(txs[0].cat, 'groceries');
  assert.equal(txs[1].n, 'Werkgever BV'); assert.equal(txs[1].m, 'Salaris november'); assert.equal(txs[1].cat, 'income');
});
test('any other CSV: columns are guessed from the header, or you are asked', () => {
  const ing = 'Datum;Naam / Omschrijving;Rekening;Af Bij;Bedrag (EUR);Mededelingen\n20261103;NS GROEP IZ NS REIZIGERS;NL01;Af;14,20;Pasvolgnr 1\n20261104;J. Jansen;NL01;Bij;50,00;Tikkie';
  const r = F.readStatement(ing);
  assert.equal(r.format, 'CSV');
  assert.equal(r.txs[0].a, -14.2); assert.equal(r.txs[0].cat, 'transport');
  assert.equal(r.txs[1].a, 50);
  const odd = F.readStatement('foo,bar,baz\n1,2,3');
  assert.equal(odd.needMap, true);
  const told = F.readStatement('when,what,how much\n03/11/2026,Coffee,-3.20', { map: { date: 0, name: 1, amount: 2 } });
  assert.equal(told.txs[0].d, '2026-11-03'); assert.equal(told.txs[0].a, -3.2);
});
test('your own rules beat the built-in hints, and never touch what you sorted by hand', () => {
  const txs = F.readStatement('date,description,amount\n2026-11-01,Shell Delft,-40\n2026-11-02,Corner shop 0042,-8\n2026-11-03,Corner shop 0077,-6', {}).txs;
  assert.equal(txs[0].cat, 'transport'); assert.equal(txs[1].cat, '');
  assert.equal(F.ruleKey(txs[1]), 'corner shop');
  txs[2].cat = 'eating'; txs[2].man = true;
  const changed = F.recategorise(txs, [{ id: 'r1', match: 'corner shop', cat: 'groceries' }, { id: 'r2', match: 'shell', cat: 'travel' }]);
  assert.equal(changed.length, 2);
  assert.equal(txs[0].cat, 'travel'); assert.equal(txs[1].cat, 'groceries'); assert.equal(txs[2].cat, 'eating');
});
test('totals leave transfers out, and a refund lowers its category', () => {
  const tx = (a, cat) => ({ id: String(Math.random()), d: '2026-11-10', a, cur: 'EUR', n: '', m: '', acc: '', cat });
  const t = F.totals([tx(-100, 'groceries'), tx(-40, 'shopping'), tx(15, 'shopping'), tx(2000, 'income'), tx(-500, 'transfer'), tx(500, 'transfer'), tx(-10, '')], F.DEFAULT_CATS);
  assert.equal(t.spent, 135); assert.equal(t.income, 2000); assert.equal(t.net, 1865);
  assert.deepEqual(t.rows.map(r => [r.id, r.v]), [['groceries', 100], ['shopping', 25], ['', 10]]);
});
test('a transaction from the bank link takes the same shape as one from a file', () => {
  const t = F.fromBank({ entry_reference: 'E1', transaction_amount: { currency: 'EUR', amount: '23.45' }, credit_debit_indicator: 'DBIT', status: 'BOOK', booking_date: '2026-11-03', creditor: { name: 'Albert Heijn 1234' }, remittance_information: ['Betaalpas'] }, 'ABN ••1234');
  assert.equal(t.a, -23.45); assert.equal(t.d, '2026-11-03'); assert.equal(t.n, 'Albert Heijn 1234'); assert.equal(t.cat, 'groceries'); assert.equal(t.src, 'bank');
  assert.ok(t.id.startsWith('b-'));
  assert.equal(F.fromBank({ transaction_amount: {} }, 'x'), null);
});
test('dates in the spellings banks use', () => {
  assert.equal(F.parseDate('2026-11-03 10:00:00'), '2026-11-03');
  assert.equal(F.parseDate('20261103'), '2026-11-03');
  assert.equal(F.parseDate('03-11-2026'), '2026-11-03');
  assert.equal(F.parseDate('3/11/2026'), '2026-11-03');
  assert.equal(F.parseDate('11/25/2026'), '2026-11-25');            // only one reading is possible
  assert.equal(F.parseDate('nonsense'), '');
});

test('an openGym backup is read, in pounds if the profile says so', () => {
  const doc = { state: { unit: 'lb', customEx: [{ id: 'cx1', n: 'Cable Fly' }], routines: [{ id: 'r1', name: 'Upper' }],
    workouts: [{ id: 'a', d: '2026-11-10', start: Date.parse('2026-11-10T17:00:00Z'), end: Date.parse('2026-11-10T18:00:00Z'), routineId: 'r1',
      entries: [{ id: 'barbell-bench-press', sets: [{ w: 220, r: 5, done: true }, { w: 220, r: 4, done: false }] }, { id: 'cx1', sets: [{ w: 30, r: 12, done: true }] }] }] } };
  const { source, workouts } = G.fromFile(JSON.stringify(doc));
  assert.equal(source, 'openGym');
  assert.equal(workouts[0].title, 'Upper');
  assert.deepEqual(workouts[0].ex.map(x => x.name), ['Barbell Bench Press', 'Cable Fly']);
  assert.equal(workouts[0].ex[0].sets.length, 1);                              // the set that was not done is left out
  assert.ok(Math.abs(workouts[0].ex[0].sets[0].kg - 99.79) < 0.01);
  assert.throws(() => G.fromFile('{"hello":1}'), /No workouts/);
});
test('the coach finds your place in the split and builds the next session from the last one like it', () => {
  const day = 86400000, t0 = Date.parse('2026-10-01T17:00:00Z');
  const w = (i, title, ex) => ({ id: 'w' + i, title, start: t0 + i * day, end: t0 + i * day + 3600000, ex: ex.map(([name, kg, ...reps]) => ({ name, tid: '', sets: reps.map(r => ({ t: 'normal', kg, reps: r })) })) });
  const split = ['Upper', 'Lower', 'Upper', 'Lower', 'Arms'];
  const hist = [
    w(0, 'Upper', [['Bench', 80, 8, 8, 7]]), w(1, 'Lower', [['Squat', 100, 5, 5, 5]]), w(2, 'Upper', [['Overhead Press', 40, 8, 8]]), w(3, 'Lower', [['Deadlift', 120, 5, 5]]), w(4, 'Arms', [['Curl', 15, 12, 12]]),
    w(7, 'Upper', [['Bench', 80, 9, 8, 8]]), w(8, 'Lower', [['Squat', 100, 6, 5, 5]])
  ];
  const twice = hist.slice(0, 5).concat(hist.slice(0, 5).map((x, i) => ({ ...x, start: x.start + 7 * day, id: 'z' + i })));
  assert.deepEqual(G.guessSplit(twice), split);
  const next = G.nextWorkout(hist, split);
  assert.equal(next.title, 'Upper'); assert.equal(next.slot, 2);                // the second Upper of the cycle, not the first
  assert.deepEqual(next.items.map(i => i.name), ['Overhead Press']);            // built from the same slot one cycle ago
  assert.equal(next.items[0].sets, 2); assert.equal(next.items[0].kg, 40); assert.equal(next.items[0].reps, 9);
  const after = G.nextWorkout([...hist, w(9, 'Upper', [['Overhead Press', 40, 9, 9]])], split);
  assert.equal(after.title, 'Lower'); assert.equal(after.slot, 3);
  assert.deepEqual(after.items.map(i => i.name), ['Deadlift']);
  assert.equal(G.nextWorkout([], split), null);
  // you can pick another session: it is built from the last time you did it, and the due one is still known
  const arms = G.nextWorkout(hist, split, 4);
  assert.equal(arms.title, 'Arms'); assert.equal(arms.slot, 4); assert.equal(arms.due, 2);
  assert.deepEqual(arms.items.map(i => i.name), ['Curl']);
  assert.equal(G.nextWorkout(hist, split, 2).slot, 2);                          // picking the due one changes nothing
});

test('a bank balance: available first, summed per currency', () => {
  const amt = (a, t, c = 'EUR') => ({ balance_amount: { amount: a, currency: c }, balance_type: t });
  assert.equal(F.pickBalance([amt('100.00', 'CLBD'), amt('80.50', 'ITAV')]).amount, 80.5);
  assert.equal(F.pickBalance([amt('-12.30', 'OTHR')]).amount, -12.3);
  assert.equal(F.pickBalance([amt('x', 'ITAV')]), null);
  const acct = (amount, currency = 'EUR') => ({ balance: { amount, currency, at: '2026-12-11T10:00:00Z' } });
  const links = [{ status: 'active', accounts: [acct(1000.1), acct(200.2), acct(50, 'GBP')] }, { status: 'expired', accounts: [acct(9)] }];
  assert.deepEqual([F.bankBalance(links, 'EUR').amount, F.bankBalance(links, 'EUR').count], [1200.3, 2]);
  assert.equal(F.bankBalance([], 'EUR'), null);
});

test('the year chart counts every amount that came in as green', () => {
  const cats = F.DEFAULT_CATS, tx = (a, cat) => ({ d: '2026-03-05', a, cat });
  const m = F.yearMonths([tx(3000, 'income'), tx(25, 'groceries'), tx(500, 'transfer'), tx(-80, 'groceries'), tx(-200, 'transfer')], 2026, cats)[2];
  assert.equal(m.inflow, 3525);
  assert.equal(m.out, 80);
});
