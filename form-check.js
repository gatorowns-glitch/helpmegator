/**
 * The contact form's invisible spam check (form-guard.php). Gets a small puzzle
 * from form-check.php, solves it in the background and sends the answer with the
 * form. Nobody sees it or clicks anything.
 *
 * The same file is the page's script and, loaded as a Worker, the thing that does
 * the sums, so the page never stutters.
 */
(function (root) {
  'use strict';

  // ---- SHA-256 of a short ASCII string, as hex ----------------------------------------
  var K = [], H0 = [];
  (function () {
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    for (var n = 2, found = 0; found < 64; n++) {
      var prime = true;
      for (var f = 2; f * f <= n; f++) { if (n % f === 0) { prime = false; break; } }
      if (!prime) { continue; }
      if (found < 8) { H0[found] = frac(Math.pow(n, 1 / 2)); }
      K[found++] = frac(Math.pow(n, 1 / 3));
    }
  })();

  function sha256(text) {
    var bytes = text.length, blocks = ((bytes + 8) >> 6) + 1, m = new Array(blocks * 16), i, t;
    for (i = 0; i < m.length; i++) { m[i] = 0; }
    for (i = 0; i < bytes; i++) { m[i >> 2] |= (text.charCodeAt(i) & 255) << (24 - (i % 4) * 8); }
    m[bytes >> 2] |= 128 << (24 - (bytes % 4) * 8);
    m[m.length - 1] = bytes * 8;

    var h = H0.slice(0), w = new Array(64);
    for (var b = 0; b < blocks; b++) {
      var v = h.slice(0);
      for (t = 0; t < 64; t++) {
        if (t < 16) {
          w[t] = m[b * 16 + t] | 0;
        } else {
          var x = w[t - 15], y = w[t - 2];
          var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
          var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
          w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
        }
        var e = v[4], a = v[0];
        var t1 = (v[7] + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & v[5]) ^ (~e & v[6])) + K[t] + w[t]) | 0;
        var t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & v[1]) ^ (a & v[2]) ^ (v[1] & v[2]))) | 0;
        v[7] = v[6]; v[6] = v[5]; v[5] = e; v[4] = (v[3] + t1) | 0;
        v[3] = v[2]; v[2] = v[1]; v[1] = a; v[0] = (t1 + t2) | 0;
      }
      for (i = 0; i < 8; i++) { h[i] = (h[i] + v[i]) | 0; }
    }
    var out = '';
    for (i = 0; i < 8; i++) { out += ('0000000' + (h[i] >>> 0).toString(16)).slice(-8); }
    return out;
  }

  /** The number in [from, to] that fits, or -1. */
  function search(puzzle, from, to) {
    for (var n = from; n <= to; n++) {
      if (sha256(puzzle.seed + '.' + n) === puzzle.target) { return n; }
    }
    return -1;
  }

  // ---- As a Worker --------------------------------------------------------------------
  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) {   // the tests
      module.exports = { sha256: sha256, search: search };
    } else {
      root.onmessage = function (e) { root.postMessage(search(e.data, 0, e.data.max)); };
    }
    return;
  }

  // ---- On the page --------------------------------------------------------------------
  var script = document.currentScript;
  var form = document.querySelector('form[data-form-check]');
  if (!form) { return; }

  var field = form.querySelector('input[name="form_check"]');
  var button = form.querySelector('button[type="submit"]');
  var label = button.textContent;
  var STALE_AFTER = 100 * 60 * 1000;   // inside HMG_TTL in form-guard.php
  var WORKER_SILENT = 4000;            // no word from the Worker by then: do the sums here too
  var WAIT_AT_MOST = 20000;            // never hangs: the form goes, and the server answers
  var DRAFT = 'hmg-quote-draft';
  var got = 0;             // when this puzzle came
  var round = 0;           // a newer puzzle makes an older answer too late
  var waiting = false;     // Send was pressed and the form has not gone yet
  var sent = false;
  var giveUp = null;

  function solve(p) {
    var mine = round, done = false;

    function answer(n) {
      if (done || mine !== round || n < 0) { return; }
      done = true;
      field.value = p.seed + '.' + n + '.' + p.sig;
      if (waiting) { go(); }
    }
    function onThePage() {
      var from = 0;
      (function slice() {
        if (done || mine !== round || from > p.max) { return; }
        var n = search(p, from, from + 1999);
        from += 2000;
        if (n >= 0) { answer(n); } else { setTimeout(slice, 0); }
      })();
    }

    try {
      var worker = new Worker(script.src);
      worker.onmessage = function (e) { worker.terminate(); answer(e.data); };
      worker.onerror = function () { worker.terminate(); onThePage(); };
      worker.postMessage(p);
      setTimeout(function () { if (!done && mine === round) { onThePage(); } }, WORKER_SILENT);
    } catch (e) {
      onThePage();
    }
  }

  function renew() {
    var mine = ++round;
    field.value = '';
    got = 0;
    fetch(form.getAttribute('data-form-check'), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) { throw new Error(String(r.status)); }
      return r.json();
    }).then(function (p) {
      if (mine !== round) { return; }
      got = Date.now();
      solve(p);
    }).catch(function () {
      // Send it anyway: the server says yes when the check itself is what broke.
      if (mine === round && waiting) { go(); }
    });
  }

  function go() {
    if (sent) { return; }
    sent = true;
    waiting = false;
    clearTimeout(giveUp);
    form.submit();   // does not fire "submit" again
  }

  function reset() {
    sent = false;
    waiting = false;
    clearTimeout(giveUp);
    button.disabled = false;
    button.textContent = label;
  }

  // What was typed is kept in this tab, so an error never costs anyone their message.
  function saveDraft() {
    var d = {};
    [].forEach.call(form.elements, function (el) {
      if (el.name && el.name !== 'form_check' && el.name !== '_honey') { d[el.name] = el.value; }
    });
    try { sessionStorage.setItem(DRAFT, JSON.stringify(d)); } catch (e) {}
  }
  function restoreDraft() {
    try {
      var d = JSON.parse(sessionStorage.getItem(DRAFT) || '{}');
      Object.keys(d).forEach(function (k) {
        if (form.elements[k] && d[k]) { form.elements[k].value = d[k]; }
      });
    } catch (e) {}
  }

  form.addEventListener('submit', function (e) {
    if (sent || waiting) { e.preventDefault(); return; }   // second click
    saveDraft();
    button.disabled = true;
    button.textContent = 'Sending\u2026';
    if (field.value && Date.now() - got < STALE_AFTER) { sent = true; return; }

    e.preventDefault();
    waiting = true;
    giveUp = setTimeout(go, WAIT_AT_MOST);
    // Still solving a fresh puzzle: its answer sends the form. Otherwise get a new one.
    if (!got || field.value) { renew(); }
  });

  // Back to a page the browser kept: its answer is spent, so start over.
  window.addEventListener('pageshow', function (e) {
    if (e.persisted) { reset(); renew(); }
  });

  if (new URLSearchParams(window.location.search).has('error')) { restoreDraft(); }
  renew();
})(typeof self !== 'undefined' ? self : this);
