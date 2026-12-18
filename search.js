/* The Living Practice: site-wide keyword search.
   Injects a search control into the page nav, opens an overlay, and lazily
   loads search-index.js (built by build-search-index.py) on first use. */
(function () {
  'use strict';
  if (window.LP_SEARCH_READY) return;
  window.LP_SEARCH_READY = true;

  var KIND = { glossary: 'Glossary', breath: 'Breath', pose: 'Pose',
               story: 'Story', section: '', page: '' };
  var loading = false, loaded = false, overlay, input, resultBox, countBox, sel = -1, rows = [];

  /* ---- theme: read the page's own background and pick a matching palette ---- */
  function theme() {
    var bg = getComputedStyle(document.body).backgroundColor || 'rgb(255,255,255)';
    var m = bg.match(/\d+/g), lum = 255;
    if (m && m.length >= 3) lum = (+m[0] * 299 + +m[1] * 587 + +m[2] * 114) / 1000;
    var dark = lum < 128;
    return dark
      ? { panel: '#15131f', edge: 'rgba(255,255,255,.14)', text: '#ece8f6', mid: '#bdb6cf',
          muted: '#8d85a8', accent: '#F0C674', hit: 'rgba(240,198,116,.22)', veil: 'rgba(0,0,0,.72)',
          row: 'rgba(255,255,255,.05)' }
      : { panel: '#FFFBF5', edge: '#E0CDB0', text: '#2C1A0E', mid: '#6B4C30',
          muted: '#9A7858', accent: '#854F0B', hit: 'rgba(200,150,46,.3)', veil: 'rgba(44,26,14,.55)',
          row: 'rgba(200,150,46,.09)' };
  }

  function css(t) {
    return '#lpq-btn{display:inline-flex;align-items:center;gap:.4rem;cursor:pointer;background:none;' +
      'border:1px solid ' + t.edge + ';border-radius:20px;padding:.25rem .7rem;font:inherit;font-size:12.5px;' +
      'color:' + t.muted + ';font-family:inherit;transition:color .15s,border-color .15s}' +
      '#lpq-btn:hover{color:' + t.accent + ';border-color:' + t.accent + '}' +
      '#lpq-veil{position:fixed;inset:0;background:' + t.veil + ';z-index:9998;display:none}' +
      '#lpq{position:fixed;z-index:9999;top:7vh;left:50%;transform:translateX(-50%);width:min(680px,92vw);' +
      'background:' + t.panel + ';border:1px solid ' + t.edge + ';border-radius:14px;display:none;' +
      'box-shadow:0 24px 60px rgba(0,0,0,.45);overflow:hidden;font-family:inherit}' +
      '#lpq.on,#lpq-veil.on{display:block}' +
      '#lpq-in{width:100%;box-sizing:border-box;padding:1rem 1.2rem;font-size:1.05rem;border:none;' +
      'border-bottom:1px solid ' + t.edge + ';background:transparent;color:' + t.text + ';outline:none;font-family:inherit}' +
      '#lpq-in::placeholder{color:' + t.muted + '}' +
      '#lpq-in::-webkit-search-cancel-button,#lpq-in::-webkit-search-decoration{-webkit-appearance:none;appearance:none}' +
      '#lpq-count{padding:.45rem 1.2rem;font-size:11px;letter-spacing:.12em;text-transform:uppercase;' +
      'color:' + t.muted + ';border-bottom:1px solid ' + t.edge + '}' +
      '#lpq-res{max-height:58vh;overflow-y:auto}' +
      '.lpq-r{display:block;padding:.7rem 1.2rem;text-decoration:none;border-bottom:1px solid ' + t.edge + ';cursor:pointer}' +
      '.lpq-r:last-child{border-bottom:none}' +
      '.lpq-r:hover,.lpq-r.sel{background:' + t.row + '}' +
      '.lpq-h{font-size:14.5px;color:' + t.text + ';margin-bottom:.15rem;line-height:1.4}' +
      '.lpq-k{font-size:10px;letter-spacing:.11em;text-transform:uppercase;color:' + t.muted + ';margin-left:.5rem}' +
      '.lpq-p{font-size:10.5px;letter-spacing:.11em;text-transform:uppercase;color:' + t.accent + ';margin-bottom:.2rem}' +
      '.lpq-s{font-size:12.5px;color:' + t.mid + ';line-height:1.6}' +
      '.lpq-s mark{background:' + t.hit + ';color:inherit;border-radius:2px;padding:0 1px}' +
      '.lpq-note{padding:1.1rem 1.2rem;font-size:13px;color:' + t.muted + ';line-height:1.7}' +
      '@media(max-width:620px){#lpq{top:2vh;width:96vw}#lpq-res{max-height:70vh}}';
  }

  /* ----------------------------------------------------------- scoring ---- */
  function norm(s) {
    return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u0323\u0304\u0307\u0331]/g, '');
  }
  function score(rec, terms, phrase) {
    var hay = norm(rec.s + ' ' + rec.x + ' ' + rec.pt + ' ' + rec.t), sc = 0;
    var head = norm(rec.s + ' ' + rec.x);
    for (var i = 0; i < terms.length; i++) {
      var w = terms[i], n = 0, at = hay.indexOf(w);
      if (at < 0) return 0;                       /* every term must appear */
      while (at > -1 && n < 12) { n++; at = hay.indexOf(w, at + w.length); }
      sc += Math.min(n, 6);
      if (head.indexOf(w) > -1) sc += 14;
      if (new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(head)) sc += 10;
    }
    if (phrase && hay.indexOf(phrase) > -1) sc += 25;
    if (norm(rec.s) === phrase) sc += 60;
    if (rec.k === 'glossary') sc += 6;            /* definitions answer keyword questions well */
    return sc;
  }
  function snippet(rec, terms) {
    var t = rec.t, n = norm(t), at = -1;
    for (var i = 0; i < terms.length && at < 0; i++) at = n.indexOf(terms[i]);
    if (at < 0) at = 0;
    var from = Math.max(0, at - 90), out = t.slice(from, from + 230);
    if (from > 0) out = '\u2026' + out;
    if (from + 230 < t.length) out += '\u2026';
    out = out.replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; });
    terms.forEach(function (w) {
      if (!w) return;
      out = out.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>');
    });
    return out;
  }
  function href(r) {
    return r.a ? (r.a.charAt(0) === '?' ? r.p + r.a.replace(/ /g, '+') : r.p + '#' + r.a) : r.p;
  }

  function run(q) {
    if (!window.LP_INDEX) return;
    var phrase = norm(q.trim());
    var terms = phrase.split(/\s+/).filter(function (w) { return w.length > 1; });
    if (!terms.length) {
      rows = []; sel = -1;
      resultBox.innerHTML = '<div class="lpq-note">Type at least two letters. Searches every page, ' +
        'all 164 glossary entries, the breath techniques, the poses and the stories.</div>';
      countBox.textContent = ''; return;
    }
    /* long sections are indexed in overlapping chunks: keep the best chunk each */
    var best = {}, hits = [];
    for (var i = 0; i < window.LP_INDEX.length; i++) {
      var rec = window.LP_INDEX[i], s = score(rec, terms, phrase);
      if (s <= 0) continue;
      var key = rec.p + '|' + rec.a + '|' + rec.s;
      if (!best[key] || s > best[key][0]) best[key] = [s, rec];
    }
    for (var k in best) if (best.hasOwnProperty(k)) hits.push(best[k]);
    hits.sort(function (a, b) { return b[0] - a[0]; });
    rows = hits.slice(0, 40).map(function (h) { return h[1]; });
    sel = rows.length ? 0 : -1;
    countBox.textContent = hits.length ? hits.length + (hits.length === 1 ? ' result' : ' results') +
      (hits.length > 40 ? ', showing 40' : '') : '';
    if (!rows.length) {
      resultBox.innerHTML = '<div class="lpq-note">Nothing found for &ldquo;' +
        q.replace(/[&<>]/g, '') + '&rdquo;. Every word has to appear, so try fewer words.</div>';
      return;
    }
    resultBox.innerHTML = rows.map(function (r, i) {
      var kl = KIND[r.k];
      if (kl && kl.toLowerCase() === (r.pt || '').toLowerCase()) kl = '';
      var kind = kl ? '<span class="lpq-k">' + kl + '</span>' : '';
      return '<a class="lpq-r' + (i === 0 ? ' sel' : '') + '" data-i="' + i + '" href="' + href(r) + '">' +
        '<div class="lpq-p">' + r.pt + '</div>' +
        '<div class="lpq-h">' + r.s + kind + '</div>' +
        '<div class="lpq-s">' + snippet(r, terms) + '</div></a>';
    }).join('');
  }

  function move(d) {
    var els = resultBox.querySelectorAll('.lpq-r');
    if (!els.length) return;
    if (sel > -1 && els[sel]) els[sel].classList.remove('sel');
    sel = (sel + d + els.length) % els.length;
    els[sel].classList.add('sel');
    els[sel].scrollIntoView({ block: 'nearest' });
  }

  function loadIndex(then) {
    if (loaded) { then(); return; }
    if (loading) return;
    loading = true;
    var s = document.createElement('script');
    s.src = 'search-index.js';
    s.onload = function () { loaded = true; loading = false; then(); };
    s.onerror = function () {
      loading = false;
      resultBox.innerHTML = '<div class="lpq-note">The search index did not load. ' +
        'It is built by build-search-index.py and saved as search-index.js beside the pages.</div>';
    };
    document.head.appendChild(s);
  }

  function open_() {
    overlay.classList.add('on');
    document.getElementById('lpq-veil').classList.add('on');
    input.focus(); input.select();
    loadIndex(function () { run(input.value); });
  }
  function close_() {
    overlay.classList.remove('on');
    document.getElementById('lpq-veil').classList.remove('on');
  }

  function build() {
    var nav = document.querySelector('nav#top-nav, nav.global-nav, nav');
    var t = theme();
    var st = document.createElement('style'); st.textContent = css(t); document.head.appendChild(st);

    var veil = document.createElement('div'); veil.id = 'lpq-veil';
    overlay = document.createElement('div'); overlay.id = 'lpq';
    overlay.innerHTML = '<input id="lpq-in" type="search" autocomplete="off" spellcheck="false" ' +
      'placeholder="Search the whole site: a pose, a term, a breath, a verse\u2026" aria-label="Search the site">' +
      '<div id="lpq-count"></div><div id="lpq-res"></div>';
    document.body.appendChild(veil); document.body.appendChild(overlay);
    input = document.getElementById('lpq-in');
    resultBox = document.getElementById('lpq-res');
    countBox = document.getElementById('lpq-count');

    var btn = document.createElement('button');
    btn.id = 'lpq-btn'; btn.type = 'button';
    btn.setAttribute('aria-label', 'Search the site');
    btn.innerHTML = '<span aria-hidden="true">\u26B2</span><span>Search</span>';
    if (nav) {
      var inner = nav.querySelector('.nav-inner, .nav-links, div') || nav;
      inner.appendChild(btn);
    } else {
      btn.style.cssText += ';position:fixed;top:.6rem;right:.8rem;z-index:9997';
      document.body.appendChild(btn);
    }

    btn.addEventListener('click', open_);
    veil.addEventListener('click', close_);
    input.addEventListener('input', function () { run(this.value); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') {
        var el = resultBox.querySelectorAll('.lpq-r')[sel];
        if (el) { e.preventDefault(); location.href = el.getAttribute('href'); }
      } else if (e.key === 'Escape') { close_(); }
    });
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (e.key === 'Escape') { close_(); return; }
      if (tag === 'input' || tag === 'textarea' || e.target.isContentEditable) return;
      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault(); open_();
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
