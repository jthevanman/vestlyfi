// Keeps the site owner's own visits out of Google Analytics.
// Visiting any page with ?internal=1 marks this browser as the owner's
// (localStorage vf_internal=1); ?internal=0 undoes it. While marked, GA is
// switched off with its standard ga-disable flag, so events still reach
// dataLayer (handy for testing) but nothing is sent to Google.
// Load this with a plain <script src> (no async/defer) BEFORE the gtag loader
// on every page, so the flag is set before the analytics config runs.
try {
  var vfq = new URLSearchParams(location.search);
  if (vfq.has('internal')) {
    if (vfq.get('internal') === '0') localStorage.removeItem('vf_internal');
    else localStorage.setItem('vf_internal', '1');
  }
  if (localStorage.getItem('vf_internal') === '1') window['ga-disable-G-NPZ7QVQQNS'] = true;
} catch (e) {}
