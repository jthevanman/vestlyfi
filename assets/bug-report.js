/* Sends a bug report to two places at once: Formspree, which emails it to
 * VestlyFi, and the bug_reports table in Supabase, which keeps it for good.
 *
 *   const res = await sendBugReport({ description, email, page, userAgent });
 *   if (res.ok) ...
 *
 * It succeeds as soon as either one accepts the report, so a failure on one
 * side never loses it or shows the visitor an error.
 */
(function () {
  'use strict';

  const FORMSPREE = 'https://formspree.io/f/xjgaydej';
  const TABLE = 'https://bgbxninvpfhizjalicee.supabase.co/rest/v1/bug_reports';
  // Public key. The table's rules let it add a report and nothing else.
  const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJnYnhuaW52cGZoaXpqYWxpY2VlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMwOTg1NzMsImV4cCI6MjA4ODY3NDU3M30.W74cdfwClaYMC1YVyh4zRp-8ylqvFN61cCpSERe2tWg';

  // Lengths match the checks on the table.
  const clip = (value, max) => String(value || '').trim().slice(0, max);

  function post(url, headers, body) {
    // keepalive lets the slower request finish if the visitor leaves the page.
    return fetch(url, { method: 'POST', keepalive: true, headers, body: JSON.stringify(body) })
      .then(res => { if (!res.ok) throw new Error('HTTP ' + res.status); });
  }

  window.sendBugReport = function (report) {
    const typed = clip(report.email, 254);
    const email = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(typed) ? typed : null;
    // Formspree refuses the whole report if "email" is not a real address, so
    // a blank or mistyped one goes along as plain text instead.
    const { email: _, ...rest } = report;
    const toEmail = post(FORMSPREE,
      { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      email ? { ...rest, email } : { ...rest, contact: typed || 'Not provided' });
    const toTable = post(TABLE,
      { 'Content-Type': 'application/json', 'apikey': ANON, 'Authorization': 'Bearer ' + ANON, 'Prefer': 'return=minimal' },
      {
        description: clip(report.description, 5000),
        email,
        page: clip(report.page, 300),
        user_agent: clip(report.userAgent, 500),
      });
    return Promise.any([toEmail, toTable]).then(() => ({ ok: true }), () => ({ ok: false }));
  };
})();
