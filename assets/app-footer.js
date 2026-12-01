/* VestlyFi app footer: the footer on the signed-in tools. One file so every
   tracker shows the same footer. Usage, at the bottom of the page's content:
     <footer data-vf-foot data-bug="openBugModal"></footer>
     <script src="/assets/app-footer.js"></script>
   data-bug: the page's own function that opens its Report a bug form.
   data-vf-foot="flush": drop the side padding when the footer sits inside the
   page's padded content column, so it lines up with the cards above it.
   Any <a> links written inside the <footer> are kept, after Privacy.
   Colors come from the page's theme tokens (--line, --muted, --cream, --accent). */
(function () {
  const BUG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 8h-2.81a5.985 5.985 0 0 0-1.82-1.96L17 4.41 15.59 3l-2.17 2.17a6.002 6.002 0 0 0-2.84 0L8.41 3 7 4.41l1.62 1.63C7.88 6.55 7.33 7.22 6.81 8H4v2h2.09c-.05.33-.09.66-.09 1v1H4v2h2v1c0 .34.04.67.09 1H4v2h2.81c1.04 1.79 2.97 3 5.19 3s4.15-1.21 5.19-3H20v-2h-2.09c.05-.33.09-.66.09-1v-1h2v-2h-2v-1c0-.34-.04-.67-.09-1H20V8zm-6 8h-4v-2h4v2zm0-4h-4v-2h4v2z"/></svg>';
  const CSS = `
.vf-foot { box-sizing:border-box; position:relative; z-index:1; width:100%; max-width:1100px; margin:0 auto; padding:18px 40px; border-top:1px solid var(--line); display:flex; justify-content:space-between; align-items:center; gap:16px; font-family:'Outfit',sans-serif; }
.vf-foot-copy { color:var(--muted); font-size:0.72rem; }
.vf-foot-links { display:flex; flex-wrap:wrap; gap:14px; align-items:center; }
.vf-foot-links a { color:var(--muted); text-decoration:none; font-size:0.7rem; transition:color .15s; }
.vf-foot-links a:hover { color:var(--accent); }
.vf-foot-bug { display:inline-flex; align-items:center; gap:5px; padding:5px 10px; border-radius:7px; border:1px solid var(--line); background:none; color:var(--muted); font-family:'Outfit',sans-serif; font-size:0.7rem; cursor:pointer; transition:border-color .15s, color .15s; }
.vf-foot-bug:hover { border-color:var(--muted); color:var(--cream); }
.vf-foot-bug svg { width:12px; height:12px; }
@media (max-width:600px) { .vf-foot { padding:16px; flex-direction:column; align-items:flex-start; } }
/* Inside a container that already has side padding: line up with its content. */
.vf-foot[data-vf-foot="flush"] { padding-left:0; padding-right:0; }
`;
  if (!document.getElementById('vf-foot-css')) {
    const st = document.createElement('style');
    st.id = 'vf-foot-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  document.querySelectorAll('[data-vf-foot]:not(.vf-foot)').forEach(el => {
    const extra = [...el.querySelectorAll('a')];
    el.classList.add('vf-foot');
    el.innerHTML = `<span class="vf-foot-copy">&copy; ${new Date().getFullYear()} VestlyFi</span><div class="vf-foot-links"></div>`;
    const links = el.querySelector('.vf-foot-links');
    links.insertAdjacentHTML('beforeend', '<a href="/privacy/">Privacy</a>');
    extra.forEach(a => links.appendChild(a));
    const fn = el.dataset.bug;
    if (fn) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'vf-foot-bug';
      b.innerHTML = BUG + 'Report a bug';
      b.addEventListener('click', () => { if (typeof window[fn] === 'function') window[fn](); });
      links.appendChild(b);
    }
  });
})();
