/* Budget sankey: one month of a budget drawn as a flow diagram on a canvas,
   for the Budget tracker's share card.

   Columns: income (where money came from, then the month's total),
   Categories, Subcategories.

   Accuracy: every bar and band uses ONE pixels-per-dollar scale for the whole
   chart, so a $1,000 band is exactly twice a $500 band in every column.
   Labels get their room by spacing bars apart, never by stretching a bar.
   When there is too much to label, the smallest subcategories fold into
   "Other (n)" rather than shrinking the text.

   VFBudgetSankey.draw(canvas, data, opts) -> layout (with .checks)
   data = {
     month: 'November 2026',
     sources:    [{ name, value }],                       // income subcategories
     categories: [{ name, kind: 'expense'|'saving', color?, value?, subs: [{ name, value }] }]
   }
   opts = { hide: false, fmt: n => '$1,234' }                // n is a whole number */
(function (root) {
  'use strict';

  const W = 1200, PAD = 44, NW = 16, SC = 2;
  const MIN_H = W, MAX_H = W * 1.25, FOOT = 46;    // image between square and 4:5 tall
  const G_SRC = 14, G_CAT = 12, G_SUB = 4, G_SUBGRP = 18;
  const C = {
    bg: '#141414', edge: '#000000', gold: '#dcc392', cream: '#ededed', dim: '#b4b4b4',
    mut: '#8d8d8d', hair: 'rgba(255,255,255,0.12)', red: '#e8706a', redT: '#ef8f89',
    green: '#5cc28e', other: '#8d8d8d'
  };
  // Same hues the tracker gives its starter categories, then spares that stay
  // apart from them, from saving green and from income gold.
  const NAMED = { housing: '#7aa7ff', food: '#f0a35e', transportation: '#4cc3b5', personal: '#d08cf0' };
  const SPARE = ['#ff8f8f', '#6fc8ff', '#f78fc0', '#b3a1ff', '#c6d46e', '#9aa9c4', '#e6a77f', '#7fd8d0', '#d9a3c9', '#a3b86c'];
  const F = {
    word: '700 32px "Exo 2", sans-serif',
    month: '400 22px Outfit, sans-serif',
    sumL: '400 25px Outfit, sans-serif',
    sumV: '600 26px Outfit, sans-serif',
    name: '600 24px Outfit, sans-serif',
    amt: '400 21px Outfit, sans-serif',
    sub: '400 22px Outfit, sans-serif',
    subAmt: '400 20px Outfit, sans-serif'
  };
  const NAME_LH = 27, AMT_GAP = 25, SUB_LH = 26;   // line spacing
  const SRC_MAX = 200, CAT_MAX = 236, SUB_MAX = 300; // label widths
  const A_SRC = 0.2, A_CAT = 0.4, A_SUB = 0.34;

  const sumV = a => a.reduce((s, x) => s + x.value, 0);
  const desc = (a, b) => b.value - a.value;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const defFmt = n => '$' + Math.round(n).toLocaleString('en-US');

  /* Whole numbers that add up exactly to target (largest remainder), so the
     dollars and percents printed on the card always reconcile. */
  function lr(values, target) {
    const s = values.reduce((a, b) => a + b, 0);
    if (!(s > 0) || target <= 0) return values.map(() => 0);
    const raw = values.map(v => v / s * target), fl = raw.map(Math.floor);
    const rem = target - fl.reduce((a, b) => a + b, 0);
    raw.map((r, i) => [r - fl[i], i]).sort((a, b) => b[0] - a[0]).slice(0, rem).forEach(([, i]) => fl[i]++);
    return fl;
  }

  function fitText(ctx, t, maxW) {
    if (ctx.measureText(t).width <= maxW) return t;
    let s = t;
    while (s.length > 1 && ctx.measureText(s.trimEnd() + '…').width > maxW) s = s.slice(0, -1);
    return s.trimEnd() + '…';
  }
  // Up to two lines; only text past the second line is cut.
  function wrap2(ctx, text, maxW, lastW) {
    if (ctx.measureText(text).width <= Math.min(maxW, lastW)) return [text];
    const words = text.split(/\s+/);
    let a = '';
    for (let i = 0; i < words.length; i++) {
      const t = a ? a + ' ' + words[i] : words[i];
      if (a && ctx.measureText(t).width > maxW) return [fitText(ctx, a, maxW), fitText(ctx, words.slice(i).join(' '), lastW)];
      a = t;
    }
    return ctx.measureText(a).width <= lastW ? [a] : [fitText(ctx, a, maxW)];
  }
  const pctText = (p, v) => p === 0 && v > 0 ? '<1%' : p + '%';

  /* ── 1. Shape the data: sort, fold, round for display ── */
  function prepare(d, p, opts) {
    const fmt = opts.fmt || defFmt, hide = !!opts.hide;
    const pos = v => +v > 0.005;
    let sources = (d.sources || []).filter(s => pos(s.value)).map(s => ({ name: String(s.name || 'Income'), value: +s.value }));
    sources.sort(desc);
    if (sources.length > 5) {
      const rest = sources.slice(4);
      sources = sources.slice(0, 4).concat({ name: 'Other income (' + rest.length + ')', value: sumV(rest) });
    }
    const income = sumV(sources);

    const all = [];
    for (const c of d.categories || []) {
      const subs = (c.subs || []).filter(s => pos(s.value)).map(s => ({ name: String(s.name), value: +s.value }));
      const value = subs.length ? sumV(subs) : +c.value || 0;
      if (!(value > 0.005)) continue;
      all.push({ name: String(c.name), kind: c.kind === 'saving' ? 'saving' : 'expense', color: c.color || null, value, subs, nsubs0: subs.length });
    }
    const totalSubs = all.reduce((a, c) => a + c.subs.length, 0);
    const spend = all.filter(c => c.kind === 'expense').sort(desc);
    const saving = all.filter(c => c.kind === 'saving').sort(desc);
    const out = sumV(spend) + sumV(saving);
    const T = Math.max(income, out);

    // Categories past the cap fold into one "Other (n)". A lone item is never
    // folded: "Other" holding one thing hides its name for no gain.
    let keep = spend, fold = [];
    if (spend.length > p.catCap) { keep = spend.slice(0, p.catCap - 1); fold = spend.slice(p.catCap - 1); }
    if (fold.length) keep = keep.concat({ name: 'Other (' + fold.length + ')', kind: 'expense', isOther: true, value: sumV(fold), subs: [] });
    const cats = keep.concat(saving);

    // Subcategories compete for one shared row budget, biggest first across
    // the whole month, so space goes to the subcategories that matter most.
    const cands = cats.filter(c => c.subs.length >= 2);
    cats.forEach(c => { c.subs.sort(desc); c.sel = 0; c.ext = false; });
    const rowsFor = list => list.reduce((a, c) => {
      if (!c.sel) return a;
      const rest = c.subs.length - c.sel;
      return a + c.sel + Math.min(rest, 1);
    }, 0);
    const pool = cands.flatMap(c => c.subs.map(s => ({ c, s }))).sort((a, b) => b.s.value - a.s.value);
    for (const { c } of pool) {
      c.sel++;
      if (rowsFor(cands) > p.subRows) c.sel--;
    }
    cands.forEach(c => {
      if (!c.sel) return;
      const rest = c.subs.slice(c.sel);
      let shown = c.subs.slice(0, c.sel);
      if (rest.length === 1) shown = c.subs.slice();
      else if (rest.length) shown = shown.concat({ name: 'Other (' + rest.length + ')', isOther: true, value: sumV(rest) });
      c.subs = shown;
      c.ext = shown.length >= 2;   // one subcategory would only repeat its category
    });
    cats.forEach(c => { if (!c.ext) c.subs = []; });

    const left = income - out, over = out - income;
    if (left >= 0.5) cats.push({ name: 'Left over', kind: 'left', value: left, subs: [], ext: false });
    // Overspending gets no node of its own: the summary line names it, and
    // the part of the total bar that income doesn't cover is drawn red.

    // Colors: tracker hues by name, then spares; never two categories alike.
    const used = new Set();
    cats.forEach(c => {
      if (c.kind === 'saving') c.color = C.green;
      else if (c.kind === 'left') c.color = C.gold;
      else if (c.isOther || /^uncategori[sz]ed$/i.test(c.name)) c.color = C.other;
      else {
        const named = NAMED[c.name.trim().toLowerCase()];
        c.color = named && !used.has(named) ? named
          : (c.color && !used.has(c.color) && c.color !== C.gold && c.color !== C.green ? c.color : null);
      }
      if (c.color && c.color !== C.other) used.add(c.color);
    });
    let si = 0;
    cats.forEach(c => {
      if (c.color) return;
      let tries = 0;
      while (used.has(SPARE[si % SPARE.length]) && tries++ < SPARE.length) si++;
      c.color = SPARE[si++ % SPARE.length]; used.add(c.color);
    });

    // Display numbers: whole dollars and percents that add up on the card.
    const Tin = Math.round(income), Tout = Math.round(T), overD = over >= 0.5 ? Tout - Tin : 0;
    lr(sources.map(s => s.value), Tin).forEach((v, i) => { sources[i].disp = v; });
    lr(cats.map(c => c.value), Tout).forEach((v, i) => { cats[i].disp = v; });
    const base = income > 0 ? income : T;
    const pctAll = Math.round(T / base * 100);
    lr(cats.map(c => c.value), pctAll).forEach((v, i) => { cats[i].pct = v; });
    lr(sources.map(s => s.value), income > 0 ? 100 : 0).forEach((v, i) => { sources[i].pct = v; });
    cats.forEach(c => {
      lr(c.subs.map(s => s.value), c.disp).forEach((v, i) => { c.subs[i].disp = v; });
      lr(c.subs.map(s => s.value), c.pct).forEach((v, i) => { c.subs[i].pct = v; });
    });
    // How much of the month the chart names at its finest level: a dollar in
    // a named subcategory (or a category with nothing finer to show) counts
    // 2, in a named category 1, inside "Other (n)" 0.
    let detail = 0;
    cats.forEach(c => {
      if (c.isOther) return;
      if (c.kind === 'left' || c.nsubs0 <= 1) detail += 2 * c.value;
      else if (c.ext) c.subs.forEach(s => { detail += (s.isOther ? 1 : 2) * s.value; });
      else detail += c.value;
    });
    // With a subcategory column, a category with nothing finer to show runs
    // straight through to it (no bar or label in the middle), so every flow
    // ends at the right edge where readers look for where the money went.
    if (cats.some(c => c.ext)) cats.forEach(c => {
      if (c.ext) return;
      c.ext = true; c.pass = true;
      c.subs = [{ name: c.name, value: c.value, disp: c.disp, pct: c.pct, pass: true }];
    });
    const dsum = kind => cats.filter(c => c.kind === kind).reduce((a, c) => a + c.disp, 0);
    const psum = kind => cats.filter(c => c.kind === kind).reduce((a, c) => a + c.pct, 0);
    return {
      month: d.month || '', hide, fmt, sources, cats, income, T, Tin, Tout, base, pctAll,
      totalSubs, score: T > 0 ? detail / T : 0,
      totals: {
        spent: dsum('expense'), saved: dsum('saving'), left: dsum('left'), over: overD,
        spentPct: psum('expense'), savedPct: psum('saving'), leftPct: psum('left'),
        overPct: overD ? pctAll - (income > 0 ? 100 : 0) : 0
      }
    };
  }

  /* ── 2. Place everything ── */
  function layout(ctx, P) {
    const hide = P.hide, fmt = P.fmt;
    const hasSrc = P.sources.length > 1;
    const cats = P.cats, groups = cats.filter(c => c.ext), hasSubs = groups.length > 0;
    const mw = (font, t) => { ctx.font = font; return ctx.measureText(t).width; };
    const v = n => hide ? pctText(n.pct, n.value) : fmt(n.disp);
    const catLine2 = c => hide ? pctText(c.pct, c.value) : fmt(c.disp) + '  ·  ' + pctText(c.pct, c.value);

    // Total bar: with one source it IS that source; with several it is the
    // sum. In an overspent month it is as tall as the money that went out,
    // and its label still names the income.
    const tot = { col: 1, value: P.T, color: C.gold };
    if (hasSrc) { tot.name = 'Income'; tot.l2 = hide ? '' : fmt(P.Tin); }
    else { const s = P.sources[0]; tot.name = s ? s.name : 'Spending'; tot.l2 = s ? v(s) : fmt(P.Tout); }

    // Name lines (wrapped to two, then cut) and the slot each label needs.
    const block = n => { ctx.font = F.name; n.lines = wrap2(ctx, n.name, n.maxW, n.maxW); n.ls = n.lines.length * NAME_LH + 34; };
    P.sources.forEach(s => { s.maxW = SRC_MAX; s.l2 = v(s); block(s); });
    if (!hasSrc) { tot.maxW = SRC_MAX; block(tot); }
    // A pass-through category has no bar or label in the middle column.
    cats.forEach(c => { if (c.pass) { c.ls = 0; c.hidden = true; return; } c.maxW = CAT_MAX; c.l2 = catLine2(c); block(c); });
    groups.forEach(g => g.subs.forEach(s => {
      if (s.pass) { s.maxW = SUB_MAX; s.l2 = catLine2(s); block(s); return; }
      s.l2 = v(s);
      const aw = mw(F.subAmt, s.l2);
      ctx.font = F.sub; s.lines = wrap2(ctx, s.name, SUB_MAX, SUB_MAX - aw - 10);
      s.ls = s.lines.length === 1 ? 32 : 32 + SUB_LH;
    }));
    const wBlock = n => Math.max(...n.lines.map(t => mw(F.name, t)), n.l2 ? mw(F.amt, n.l2) : 0);
    const wSub = s => { const last = mw(F.sub, s.lines[s.lines.length - 1]) + 10 + mw(F.subAmt, s.l2); return Math.max(last, s.lines.length > 1 ? mw(F.sub, s.lines[0]) : 0); };
    const srcLW = hasSrc ? Math.max(...P.sources.map(wBlock)) : wBlock(tot);
    const catLW = Math.max(0, ...cats.filter(c => !c.pass).map(wBlock));
    const subLW = hasSubs ? Math.max(...groups.flatMap(g => g.subs.map(s => s.pass ? wBlock(s) : wSub(s)))) : 0;

    // Horizontal: label gutters are measured, the flows take what is left.
    let x0 = null, x1, x2, x3 = null;
    const left = PAD + srcLW + 14;
    if (hasSubs) { x3 = W - PAD - subLW - 12 - NW; x2 = x3 - NW - (catLW + 12 + 64); }
    else x2 = W - PAD - catLW - 12 - NW;
    if (hasSrc) {
      // Sources to total is a short hop: it mostly restates the total.
      const fa = clamp(Math.round((x2 - left) * 0.22), 80, 150);
      x0 = left; x1 = x0 + NW + fa;
    } else x1 = left;
    const flowB = x2 - (x1 + NW), MAX_FLOW = 560;
    if (flowB > MAX_FLOW) {           // one long flow looks empty: cap it and centre
      const ex = flowB - MAX_FLOW;
      if (x0 !== null) x0 += ex / 2;
      x1 += ex / 2; x2 -= ex / 2;
    }

    // Vertical: every column needs a slot per label; k is the largest
    // pixels-per-dollar that lets the tallest column fit.
    const top = 186 + (hasSrc ? 44 : 0);
    const stack = (items, gap, k) => items.length ? items.reduce((a, n) => a + Math.max(n.value * k, n.ls), 0) + gap * (items.length - 1) : 0;
    const subStack = k => groups.reduce((a, g) => a + stack(g.subs, G_SUB, k), 0) + G_SUBGRP * Math.max(0, groups.length - 1);
    // Categories after the last one with subcategories (Left over, usually)
    // get the space beside them to themselves: no subcategory band may run
    // past them and cut through their labels.
    let lastExt = -1;
    cats.forEach((c, i) => { if (c.ext) lastExt = i; });
    const tail = cats.slice(lastExt + 1), firstTail = hasSubs && tail.length ? tail[0] : null;
    const SLACK = 24;
    const tailH = k => firstTail ? stack(tail, G_CAT, k) + G_CAT : 0;
    const colH = k => Math.max(P.T * k, hasSrc ? stack(P.sources, G_SRC, k) : 0, stack(cats, G_CAT, k),
      hasSubs ? Math.max(subStack(k), subStack(k) + tailH(k) - SLACK) : 0);
    const need = colH(0);
    const minChart = MIN_H - FOOT - top, maxChart = MAX_H - FOOT - top;
    if (need > maxChart) return { tooTall: true, need };
    const chartH = Math.round(clamp(need * 1.15 + 300, minChart, maxChart));
    let lo = 0, hi = chartH / P.T;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (colH(m) <= chartH) lo = m; else hi = m; }
    const k = lo, bottom = top + chartH;

    const nodes = [], bands = [];
    const slot = n => Math.max(n.value * k, n.ls);
    const place = (n, slotTop) => { const s = slot(n); n.slotTop = slotTop; n.h = n.value * k; n.y = slotTop + (s - n.h) / 2; n.cy = slotTop + s / 2; return s; };
    // Items keep their order; each moves as near its wanted spot as it can.
    // Sweep down pushing apart, then up from the bottom edge.
    const resolve = (items, lo, hi, gap) => {
      let prev = lo - gap;
      items.forEach(o => { o.y = Math.max(o.y, prev + gap, o.minY == null ? -Infinity : o.minY); prev = o.y + o.h; });
      let next = hi + gap;
      for (let i = items.length - 1; i >= 0; i--) { const o = items[i]; o.y = Math.min(o.y, next - gap - o.h); next = o.y; }
    };

    tot.h = P.T * k; tot.x = x1; tot.y = top + (chartH - tot.h) / 2; tot.cy = tot.y + tot.h / 2;
    nodes.push(tot);
    {   // Categories: stacked and centred; spare height becomes a little air.
      const n = cats.length, h = stack(cats, G_CAT, k);
      const gap = G_CAT + (n > 1 ? Math.min((chartH - h) / (n - 1), 26) : 0);
      let y = top + (chartH - (h + (gap - G_CAT) * (n - 1))) / 2;
      cats.forEach(c => { c.col = 2; c.x = x2; c.initTop = y; y += place(c, y) + gap; nodes.push(c); });
    }
    if (hasSrc) {   // Sources: stacked, centred on the total bar, kept inside the chart.
      const h = stack(P.sources, G_SRC, k);
      let y = clamp(tot.cy - h / 2, top, bottom - h);
      P.sources.forEach(s => { s.col = 0; s.x = x0; s.color = C.gold; y += place(s, y) + G_SRC; nodes.push(s); });
    }
    if (hasSubs) {
      // Subcategory groups sit level with their category, and categories
      // with subcategories move level with their group, a few rounds until
      // both settle. Groups stop above the first tail category.
      let gs, subsBottom = top;
      const need = subStack(k);
      const placeSubs = () => {
        // Never tighter than the groups need: if the tail sits too high, the
        // groups overrun it this round and placeCats pushes the tail down.
        const hi = firstTail ? clamp(firstTail.slotTop + SLACK, top + need, bottom) : bottom;
        gs = groups.map(g => { const h = stack(g.subs, G_SUB, k); return { g, h, y: g.cy - h / 2 }; });
        resolve(gs, top, hi, G_SUBGRP);
        const last = gs[gs.length - 1]; subsBottom = last.y + last.h;
      };
      const placeCats = () => {
        const byG = new Map(gs.map(o => [o.g, o]));
        const items = cats.map(c => {
          const o = byG.get(c), h = slot(c);
          return { c, h, y: o ? o.y + o.h / 2 - h / 2 : c.initTop, minY: c === firstTail ? subsBottom - SLACK : null };
        });
        resolve(items, top, bottom, G_CAT);
        items.forEach(o => place(o.c, o.y));
      };
      for (let i = 0; i < 4; i++) { placeSubs(); placeCats(); }
      placeSubs();
      gs.forEach(o => {
        let y = o.y;
        o.g.subs.forEach(s => { s.col = 3; s.x = x3; s.color = o.g.color; y += place(s, y) + G_SUB; nodes.push(s); });
      });
    }

    // Bands: stacked on the parent in child order, same thickness at both ends.
    if (hasSrc) {
      let off = tot.y;
      P.sources.forEach(s => {
        const h = s.value * k;
        bands.push({ x0: s.x + NW, y0: s.y, x1: tot.x, y1: off, h, value: s.value, color: s.color, alpha: A_SRC, from: s, to: tot });
        off += h;
      });
    }
    const fan = (from, kids, alpha) => {
      let off = from.y;
      kids.forEach(c => { const h = c.value * k; bands.push({ x0: from.x + NW, y0: off, x1: c.x, y1: c.y, h, value: c.value, color: c.color, alpha, from, to: c }); off += h; });
    };
    fan(tot, cats, A_CAT);
    groups.forEach(g => fan(g, g.subs, g.pass ? A_CAT : A_SUB));   // pass-through reads as one band

    // Labels, with measured boxes for the overlap checks.
    const labels = [];
    const blockLabel = (n, x, align) => {
      const bh = n.lines.length * NAME_LH + (n.l2 ? AMT_GAP : 0) - 6;
      const first = n.cy - bh / 2 + 17;
      const bases = n.lines.map((_, i) => first + i * NAME_LH);
      const amtB = bases[bases.length - 1] + AMT_GAP;
      ctx.font = F.name; const m1 = ctx.measureText(n.lines[0]);
      ctx.font = F.amt; const m2 = ctx.measureText(n.l2 || 'x');
      const w = wBlock(n), bx = align === 'right' ? x - w : x;
      const yTop = first - m1.actualBoundingBoxAscent, yBot = n.l2 ? amtB + m2.actualBoundingBoxDescent : bases[bases.length - 1] + 6;
      labels.push({ node: n, kind: 'block', x, align, bases, amtB, box: { x: bx, y: yTop, w, h: yBot - yTop } });
    };
    if (hasSrc) P.sources.forEach(s => blockLabel(s, s.x - 12, 'right'));
    else blockLabel(tot, tot.x - 12, 'right');
    cats.forEach(c => { if (!c.pass) blockLabel(c, c.x + NW + 12, 'left'); });
    groups.forEach(g => g.subs.forEach(s => {
      if (s.pass) { blockLabel(s, s.x + NW + 12, 'left'); return; }
      const x = s.x + NW + 12, two = s.lines.length > 1;
      const bases = two ? [s.cy - 6, s.cy + 20] : [s.cy + 7];
      ctx.font = F.sub; const m1 = ctx.measureText(s.lines[0]), lastW = ctx.measureText(s.lines[s.lines.length - 1]).width;
      ctx.font = F.subAmt; const m2 = ctx.measureText(s.l2);
      labels.push({ node: s, kind: 'sub', x, bases, amtX: x + lastW + 10, box: { x, y: bases[0] - m1.actualBoundingBoxAscent, w: wSub(s), h: bases[bases.length - 1] + Math.max(m1.actualBoundingBoxDescent, m2.actualBoundingBoxDescent, 5) - (bases[0] - m1.actualBoundingBoxAscent) } });
    }));
    if (hasSrc) {
      const nw = mw(F.name, tot.name), w = nw + (tot.l2 ? 10 + mw(F.amt, tot.l2) : 0), b = tot.y - 16;
      ctx.font = F.name; const m1 = ctx.measureText(tot.name);
      const x = tot.x + NW / 2 - w / 2;
      labels.push({ node: tot, kind: 'top', x, b, nameW: nw, box: { x, y: b - m1.actualBoundingBoxAscent, w, h: m1.actualBoundingBoxAscent + 6 } });
    }

    const H = Math.round(bottom + FOOT);
    const L = { W, H, k, top, bottom, chartH, x0, x1, x2, x3, hasSrc, hasSubs, nodes, bands, labels, tot, P };
    L.checks = runChecks(L);
    return L;
  }

  /* ── 3. Self checks: what a picky Reddit thread would catch ── */
  function runChecks(L) {
    const out = [], P = L.P, tol = 0.01;
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const clash = [];
    for (let i = 0; i < L.labels.length; i++) for (let j = i + 1; j < L.labels.length; j++)
      if (hit(L.labels[i].box, L.labels[j].box)) clash.push(L.labels[i].node.name + ' / ' + L.labels[j].node.name);
    out.push({ name: 'Labels never overlap', ok: !clash.length, info: clash.slice(0, 4).join(', ') });
    const outside = L.labels.filter(l => l.box.x < 8 || l.box.y < 8 || l.box.x + l.box.w > L.W - 8 || l.box.y + l.box.h > L.H - 8);
    out.push({ name: 'Labels inside the image', ok: !outside.length, info: outside.map(l => l.node.name).join(', ') });
    const intoHead = L.nodes.filter(n => n.y < L.top - 0.5 || n.y + n.h > L.bottom + 0.5).map(n => n.name)
      .concat(L.labels.filter(l => l.box.y < 156).map(l => l.node.name));
    out.push({ name: 'Nothing runs into the header or off the chart', ok: !intoHead.length, info: intoHead.slice(0, 4).join(', ') });
    const tailBad = [];
    const firstTail = L.P.cats.find((c, i, a) => !c.ext && a.slice(i).every(x => !x.ext));
    if (L.hasSubs && firstTail) L.nodes.filter(n => n.col === 3).forEach(s => { if (s.slotTop + Math.max(s.h, s.ls) > firstTail.slotTop + 24.5) tailBad.push(s.name); });
    out.push({ name: 'Subcategories stay above ' + (firstTail && L.hasSubs ? firstTail.name : 'the tail'), ok: !tailBad.length, info: tailBad.slice(0, 4).join(', ') });
    const onBar = [];
    L.labels.forEach(l => L.nodes.forEach(n => { if (n !== l.node && !n.hidden && hit(l.box, { x: n.x, y: n.y, w: NW, h: Math.max(n.h, 1) })) onBar.push(l.node.name + ' on ' + n.name); }));
    out.push({ name: 'Labels clear of every bar', ok: !onBar.length, info: onBar.slice(0, 4).join(', ') });
    // A category's label may sit on its own bands (outlined), never on a
    // neighbour's: sample every category-to-subcategory band across the label.
    const crossed = [];
    const yAt = (b, x) => {
      const m = (b.x0 + b.x1) / 2; let lo = 0, hi = 1;
      for (let i = 0; i < 30; i++) {
        const t = (lo + hi) / 2, u = 1 - t;
        const bx = b.x0 * u * u * u + 3 * m * u * u * t + 3 * m * u * t * t + b.x1 * t * t * t;
        if (bx < x) lo = t; else hi = t;
      }
      const t = lo; return b.y0 + (b.y1 - b.y0) * (3 * t * t - 2 * t * t * t);
    };
    L.labels.filter(l => l.node.col === 2).forEach(l => {
      L.bands.filter(b => b.from.col === 2 && b.from !== l.node).forEach(b => {
        if (Math.max(b.y0, b.y1) + b.h < l.box.y || Math.min(b.y0, b.y1) > l.box.y + l.box.h) return;
        for (let x = Math.max(l.box.x, b.x0); x <= Math.min(l.box.x + l.box.w, b.x1); x += 5) {
          const y = yAt(b, x);
          if (y < l.box.y + l.box.h && y + b.h > l.box.y) { crossed.push(l.node.name + ' by ' + b.from.name); break; }
        }
      });
    });
    out.push({ name: 'No label crossed by another category\'s bands', ok: !crossed.length, info: [...new Set(crossed)].slice(0, 4).join(', ') });
    L.crossed = crossed.length > 0;
    const off = L.bands.filter(b => Math.abs(b.h - b.value * L.k) > tol);
    out.push({ name: 'Bands true to the dollars (one scale)', ok: !off.length, info: L.k.toFixed(4) + ' px per dollar' });
    const bad = [];
    L.nodes.forEach(n => {
      const ins = L.bands.filter(b => b.to === n), outs = L.bands.filter(b => b.from === n);
      const inH = ins.reduce((a, b) => a + b.h, 0), outH = outs.reduce((a, b) => a + b.h, 0);
      // The total bar takes in income only; any overspending is its red part.
      const want = n === L.tot ? P.income * L.k : n.h;
      if (ins.length && Math.abs(inH - want) > tol) bad.push(n.name + ' in');
      if (outs.length && Math.abs(outH - n.h) > tol) bad.push(n.name + ' out');
    });
    out.push({ name: 'Flows add up at every bar', ok: !bad.length, info: bad.join(', ') });
    const s = a => a.reduce((x, y) => x + y, 0), sumBad = [];
    if (s(P.sources.map(x => x.disp)) !== P.Tin) sumBad.push('sources');
    if (P.totals.spent + P.totals.saved + P.totals.left - P.totals.over !== P.Tin) sumBad.push('summary line');
    if (s(P.cats.map(x => x.disp)) !== P.Tout) sumBad.push('categories');
    P.cats.forEach(c => { if (c.subs.length && s(c.subs.map(x => x.disp)) !== c.disp) sumBad.push(c.name); });
    if (s(P.cats.map(x => x.pct)) !== P.pctAll) sumBad.push('percents');
    out.push({ name: 'Printed numbers add up', ok: !sumBad.length, info: sumBad.join(', ') });
    const minH = Math.min(...L.nodes.map(n => n.h));
    out.push({ name: 'Thinnest bar', ok: true, info: minH < 1 ? minH.toFixed(2) + ' px true size, drawn as a 1px line' : minH.toFixed(1) + ' px' });
    const shownSubs = P.cats.reduce((a, c) => a + c.subs.filter(x => !x.isOther && !x.pass).length, 0);
    out.push({ name: 'Subcategories named', ok: true, info: shownSubs + ' of ' + P.totalSubs });
    out.push({ name: 'Shape between square and 4:5', ok: L.H >= L.W && L.H / L.W <= 1.25, info: L.W + ' x ' + L.H });
    return out;
  }

  /* ── 4. Paint ── */
  function ribbon(ctx, b) {
    const m = (b.x0 + b.x1) / 2;
    ctx.beginPath();
    ctx.moveTo(b.x0, b.y0);
    ctx.bezierCurveTo(m, b.y0, m, b.y1, b.x1, b.y1);
    ctx.lineTo(b.x1, b.y1 + b.h);
    ctx.bezierCurveTo(m, b.y1 + b.h, m, b.y0 + b.h, b.x0, b.y0 + b.h);
    ctx.closePath();
  }
  // A dark outline keeps text readable where it crosses a band.
  function text(ctx, t, x, y) {
    ctx.lineJoin = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = C.bg; ctx.strokeText(t, x, y); ctx.fillText(t, x, y);
  }

  function paint(ctx, L) {
    const P = L.P;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, L.W, L.H);
    ctx.strokeStyle = C.edge; ctx.lineWidth = 2; ctx.strokeRect(1, 1, L.W - 2, L.H - 2);
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';

    ctx.font = F.word; ctx.fillStyle = C.gold; ctx.fillText('VestlyFi', PAD, 58);
    ctx.font = F.month; ctx.fillStyle = C.dim; ctx.textAlign = 'right'; ctx.fillText(P.month, L.W - PAD, 58); ctx.textAlign = 'left';

    // The month in one centred row, hairline dividers between the figures.
    const t = P.totals, f = P.fmt, h = P.hide;
    const segs = [];
    if (!h) segs.push(['Income', f(P.Tin)]);
    segs.push(['Spent', h ? t.spentPct + '%' : f(t.spent)]);
    if (t.saved) segs.push(['Saved', h ? t.savedPct + '%' : f(t.saved)]);
    if (t.left) segs.push(['Left over', h ? t.leftPct + '%' : f(t.left)]);
    if (t.over) segs.push(['Overspent', h ? t.overPct + '%' : f(t.over)]);
    const GAP = 30, Y = 120, mw = (font, s) => { ctx.font = font; return ctx.measureText(s).width; };
    const widths = segs.map(([l, v]) => mw(F.sumL, l) + 10 + mw(F.sumV, v));
    const tail = h ? 12 + mw(F.sumL, 'of income') : 0;
    let x = (L.W - (widths.reduce((a, b) => a + b, 0) + GAP * 2 * (segs.length - 1) + tail)) / 2;
    segs.forEach(([lab, val], i) => {
      if (i) {
        ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x + GAP + 0.5, Y - 22); ctx.lineTo(x + GAP + 0.5, Y + 6); ctx.stroke();
        x += GAP * 2;
      }
      ctx.font = F.sumL; ctx.fillStyle = C.dim; ctx.fillText(lab, x, Y); x += ctx.measureText(lab).width + 10;
      ctx.font = F.sumV; ctx.fillStyle = lab === 'Overspent' ? C.redT : C.cream; ctx.fillText(val, x, Y); x += ctx.measureText(val).width;
    });
    if (h) { ctx.font = F.sumL; ctx.fillStyle = C.mut; ctx.fillText('of income', x + 12, Y); }
    ctx.strokeStyle = C.hair; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(PAD, 152); ctx.lineTo(L.W - PAD, 152); ctx.stroke();

    // A pass-through category is one continuous shape from the total bar to
    // the right column, so no seam shows where its middle bar would be.
    const merged = new Set();
    L.nodes.filter(n => n.hidden).forEach(n => {
      const a = L.bands.find(b => b.to === n), b = L.bands.find(b => b.from === n);
      if (!a || !b) return;
      merged.add(a); merged.add(b);
      const m1 = (a.x0 + a.x1) / 2, m2 = (b.x0 + b.x1) / 2;
      ctx.beginPath();
      ctx.moveTo(a.x0, a.y0); ctx.bezierCurveTo(m1, a.y0, m1, a.y1, a.x1, a.y1);
      ctx.lineTo(b.x0, b.y0); ctx.bezierCurveTo(m2, b.y0, m2, b.y1, b.x1, b.y1);
      ctx.lineTo(b.x1, b.y1 + b.h); ctx.bezierCurveTo(m2, b.y1 + b.h, m2, b.y0 + b.h, b.x0, b.y0 + b.h);
      ctx.lineTo(a.x1, a.y1 + a.h); ctx.bezierCurveTo(m1, a.y1 + a.h, m1, a.y0 + a.h, a.x0, a.y0 + a.h);
      ctx.closePath();
      ctx.globalAlpha = A_CAT; ctx.fillStyle = n.color; ctx.fill(); ctx.globalAlpha = 1;
    });
    L.bands.forEach(b => { if (merged.has(b)) return; ribbon(ctx, b); ctx.globalAlpha = b.alpha; ctx.fillStyle = b.color; ctx.fill(); ctx.globalAlpha = 1; });
    L.nodes.forEach(n => {
      if (n.hidden) return;
      const hh = Math.max(n.h, 1), y = n.h < 1 ? n.y + n.h / 2 - 0.5 : n.y;
      ctx.save(); ctx.beginPath();
      if (hh > 6) ctx.roundRect(n.x, y, NW, hh, 3); else ctx.rect(n.x, y, NW, hh);
      ctx.clip();
      ctx.fillStyle = n.color; ctx.fillRect(n.x, y, NW, hh);
      // Total bar in an overspent month: the part income didn't cover.
      if (n === L.tot && P.T > P.income + 0.5) { ctx.fillStyle = C.red; const iy = y + P.income * L.k; ctx.fillRect(n.x, iy, NW, y + hh - iy); }
      ctx.restore();
    });
    L.labels.forEach(l => {
      const n = l.node;
      if (l.kind === 'block') {
        ctx.textAlign = l.align;
        ctx.font = F.name; ctx.fillStyle = C.cream;
        n.lines.forEach((ln, i) => text(ctx, ln, l.x, l.bases[i]));
        if (n.l2) { ctx.font = F.amt; ctx.fillStyle = C.dim; text(ctx, n.l2, l.x, l.amtB); }
        ctx.textAlign = 'left';
      } else if (l.kind === 'sub') {
        ctx.font = F.sub; ctx.fillStyle = n.isOther ? C.dim : C.cream;
        n.lines.forEach((ln, i) => text(ctx, ln, l.x, l.bases[i]));
        ctx.font = F.subAmt; ctx.fillStyle = C.dim; text(ctx, n.l2, l.amtX, l.bases[l.bases.length - 1]);
      } else {
        ctx.font = F.name; ctx.fillStyle = C.gold; text(ctx, n.name, l.x, l.b);
        if (n.l2) { ctx.font = F.amt; ctx.fillStyle = C.dim; text(ctx, n.l2, l.x + l.nameW + 10, l.b); }
      }
    });
  }

  /* Folding gets stricter until everything fits the 4:5 frame, the flows
     stay bold, and no category's label is crossed by a neighbour's bands.
     Every named row costs height, so too many rows shrink the dollar scale
     until the chart is all labels and hairlines: the total bar must fill at
     least half the chart (or nearly what it could with no subcategories at
     all).
     For each category cap (folding the smallest categories into "Other"),
     find the most subcategory rows that pass, then keep whichever layout
     names the most of the month (P.score). Folding a few small categories
     often buys room to name the big subcategories, and that wins. */
  const MIN_FILL = 0.5;
  function build(ctx, data, opts) {
    opts = opts || {};
    const fill = L => L.tot.h / L.chartH;
    const spendCount = (data.categories || []).filter(c => c.kind !== 'saving').length;
    let best = null, fallback = null;
    const caps = [];
    for (let c = Math.min(16, Math.max(spendCount, 5)); c >= 5; c--) caps.push(c);
    // One boldness bar for every cap: the best any cap reaches with no
    // subcategories, so crowding in more categories can't thin the flows.
    const bases = caps.map(catCap => { const L0 = layout(ctx, prepare(data, { catCap, subRows: 0 }, opts)); L0.params = { catCap, subRows: 0 }; return L0; });
    const fits = bases.filter(L0 => !L0.tooTall);
    const target = Math.min(MIN_FILL, Math.max(0, ...fits.map(fill)) * 0.95);
    for (const L0 of bases) {
      const catCap = L0.params.catCap;
      fallback = L0;
      if (L0.tooTall || fill(L0) < target) continue;
      const p = { catCap, subRows: Infinity };
      for (let i = 0; i < 80; i++) {
        const P = prepare(data, p, opts), L = layout(ctx, P);
        if (!L.tooTall && fill(L) >= target && !L.crossed) {
          if (!best || P.score > best.P.score + 1e-9) { L.params = Object.assign({}, p); best = L; }
          break;
        }
        if (p.subRows === Infinity) p.subRows = P.cats.reduce((a, c) => a + c.subs.length, 0);
        if (p.subRows <= 0) break;
        p.subRows = Math.max(0, p.subRows - Math.max(1, Math.round(p.subRows * 0.05)));
      }
      if (best && best.params.subRows === Infinity) break;   // everything shown already
    }
    return best || fallback;
  }

  let fontsReady = null;
  function loadFonts() {
    if (!root.document || !document.fonts) return Promise.resolve();
    if (!fontsReady) fontsReady = Promise.all([
      document.fonts.load(F.word), document.fonts.load(F.name), document.fonts.load(F.amt),
      document.fonts.load(F.sumL), document.fonts.load(F.sumV)
    ]).catch(() => {});
    return fontsReady;
  }

  async function draw(canvas, data, opts) {
    await loadFonts();
    const ctx = canvas.getContext('2d');
    const L = build(ctx, data, opts);
    canvas.width = L.W * SC; canvas.height = L.H * SC;
    ctx.setTransform(SC, 0, 0, SC, 0, 0);
    paint(ctx, L);
    return L;
  }

  root.VFBudgetSankey = { draw, build, prepare };
})(typeof window !== 'undefined' ? window : this);
