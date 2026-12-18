#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Builds search-index.js for The Living Practice.

Run from the site folder after editing any page:
    python3 build-search-index.py

Writes search-index.js, which search.js loads lazily on first use.
"""
import re, html, json, os, glob, unicodedata

SKIP = {'Readings_Review_Pass5.html'}
# site furniture that repeats on every page, and sections already indexed item by item
SKIP_IDS = {'lp-dana', 'lp-feedback', 'sec-directory', 'lp-support'}
SKIP_SECTIONS_ON = {'glossary.html', 'cosmic-banyan.html'}
TITLES = {}          # filled from each page's <title>

def text_of(frag):
    frag = re.sub(r'<(script|style)\b.*?</\1>', ' ', frag, flags=re.S | re.I)
    frag = re.sub(r'<[^>]+>', ' ', frag)
    return re.sub(r'\s+', ' ', html.unescape(frag)).strip()

def page_title(src, fname):
    m = re.search(r'<title>(.*?)</title>', src, flags=re.S | re.I)
    t = text_of(m.group(1)) if m else fname
    for tail in (' \u2014 The Living Practice', ' - The Living Practice', ' \u2014 ', ' | '):
        if tail in t:
            t = t.split(tail)[0]
            break
    return t.strip()

def strip_chrome(src):
    body = src
    for tag in ('head', 'nav', 'footer', 'script', 'style'):
        body = re.sub('<' + tag + r'\b.*?</' + tag + '>', ' ', body, flags=re.S | re.I)
    return body

records = []
CHUNK, OVERLAP = 1200, 160

def add(page, ptitle, section, anchor, body, kind, extra=''):
    """Store a record. Long bodies are chunked rather than truncated, so no
    sentence falls out of the index; search.js keeps the best chunk per anchor."""
    body = ' '.join(body.split())
    if len(body) < 25:
        return
    if len(body) <= CHUNK + OVERLAP:
        parts = [body]
    else:
        parts, i = [], 0
        while i < len(body):
            cut = min(i + CHUNK, len(body))
            if cut < len(body):                     # break on a space, not mid-word
                sp = body.rfind(' ', i + CHUNK - 200, cut)
                if sp > i:
                    cut = sp
            parts.append(body[i:cut])
            if cut >= len(body):
                break
            i = max(cut - OVERLAP, i + 1)
    for n, part in enumerate(parts):
        records.append({'p': page, 'pt': ptitle, 's': section, 'a': anchor,
                        't': part, 'k': kind, 'x': extra if n == 0 else ''})

# ---------------------------------------------------------------- page prose
for f in sorted(glob.glob('*.html')):
    if os.path.basename(f) in SKIP:
        continue
    src = open(f, encoding='utf-8').read()
    pt = page_title(src, f)
    TITLES[f] = pt
    body = strip_chrome(src)

    secs = [] if f in SKIP_SECTIONS_ON else list(re.finditer(r'<section\b([^>]*)>', body, flags=re.I))
    if secs:
        for i, m in enumerate(secs):
            attrs = m.group(1)
            idm = re.search(r'id="([^"]+)"', attrs)
            if idm and (idm.group(1) in SKIP_IDS or idm.group(1).startswith('section-s')):
                continue
            end = secs[i + 1].start() if i + 1 < len(secs) else len(body)
            frag = body[m.end():end]
            hm = re.search(r'<h[1-4][^>]*>(.*?)</h[1-4]>', frag, flags=re.S | re.I)
            if not hm:
                hm = re.search(r'class="s-title"[^>]*>(.*?)<', frag, flags=re.S | re.I)
            head = text_of(hm.group(1)) if hm else ''
            add(f, pt, head or pt, idm.group(1) if idm else '', text_of(frag), 'section')
    elif f not in SKIP_SECTIONS_ON:
        add(f, pt, pt, '', text_of(body), 'page')

# -------------------------------------------------------------- glossary
g = open('glossary.html', encoding='utf-8').read()
for m in re.finditer(r'<div class="entry" id="(e-[^"]+)" data-term="([^"]*)">(.*?)(?=<div class="entry"|<div class="letter-group"|</main>)',
                     g, flags=re.S):
    frag = m.group(3)
    h3 = re.search(r'<h3[^>]*>(.*?)</h3>', frag, flags=re.S)
    skt = re.search(r'class="skt"[^>]*>(.*?)</div>', frag, flags=re.S)
    term = text_of(h3.group(1)) if h3 else m.group(2)
    body = re.sub(r'<div class="chips">.*?</div>\s*</div>', ' ', frag, flags=re.S)
    body = re.sub(r'<div class="chips">.*', ' ', body, flags=re.S)
    body = re.sub(r'<h3[^>]*>.*?</h3>', ' ', body, flags=re.S)
    add('glossary.html', 'Glossary', term, m.group(1),
        text_of(body), 'glossary', text_of(skt.group(1)) if skt else '')

# -------------------------------------------------------------- breath techniques
pr = open('pranayama.html', encoding='utf-8').read()
cards = list(re.finditer(r'<details class="tech-card" id="(t-[^"]+)"([^>]*)>', pr))
for i, m in enumerate(cards):
    end = cards[i + 1].start() if i + 1 < len(cards) else pr.find('</main>', m.end())
    frag = pr[m.end():end if end > 0 else len(pr)]
    en = re.search(r'class="tech-en">(.*?)<', frag, flags=re.S)
    sk = re.search(r'class="tech-skt">(.*?)<', frag, flags=re.S)
    alias = re.search(r'data-name="([^"]*)"', m.group(2))
    name = text_of(en.group(1)) if en else m.group(1)
    add('pranayama.html', 'Pranayama', name, m.group(1), text_of(frag), 'breath',
        ((text_of(sk.group(1)) + ' ') if sk else '') + (alias.group(1) if alias else ''))

# -------------------------------------------------------------- poses
if os.path.exists('pose-data.js'):
    pd = open('pose-data.js', encoding='utf-8').read()
    m = re.search(r'const YOGA_POSES\s*=\s*(\{.*?\});', pd, flags=re.S)
    if m:
        try:
            data = json.loads(m.group(1))
        except Exception:
            data = {}
        for fam, poses in data.items():
            famname = fam.replace('_', ' ').title()
            for po in poses:
                nm, sk = po.get('n', ''), po.get('s', '')
                if not nm:
                    continue
                add('yoga-family-tree.html', 'Asana', nm, '?q=' + nm,
                    '%s. %s. In the %s family of poses.' % (nm, sk, famname),
                    'pose', sk + ' ' + famname)

# -------------------------------------------------------------- banyan stories
cb = open('cosmic-banyan.html', encoding='utf-8').read()
im = cb.find('const STORIES = [')
if im > -1:
    depth = 0
    for j in range(cb.find('[', im), len(cb)):
        if cb[j] == '[':
            depth += 1
        elif cb[j] == ']':
            depth -= 1
            if depth == 0:
                break
    arr = cb[cb.find('[', im):j + 1]
    for sm in re.finditer(r"id:'(s\d+)'.*?title:'((?:[^'\\]|\\.)*)'(.*?)(?=\n\s*\{\s*\n\s*id:'s|\Z)", arr, flags=re.S):
        sid, title, rest = sm.group(1), sm.group(2), sm.group(3)
        body = re.sub(r"https?://\S+", " ", rest)
        body = re.sub(r"\b(source|thisStory|sources|label|url|poses|tags|color|id|canto|verse|note)\s*:", " ", body)
        body = body.replace("\\'", "'").replace("\\\"", '"')
        body = re.sub(r"[{}\[\]']+", " ", body)
        body = re.sub(r"^[\s,]+", "", body)
        add('cosmic-banyan.html', 'Under the Banyan Tree', title.replace("\\'", "'").replace('\\\\', ''),
            'section-' + sid, text_of(body)[:3000], 'story')

# -------------------------------------------------------------- write
records = [r for r in records if r['t']]
out = 'window.LP_INDEX=' + json.dumps(records, ensure_ascii=False, separators=(',', ':')) + ';\n'
open('search-index.js', 'w', encoding='utf-8', newline='').write(out)

kinds = {}
for r in records:
    kinds[r['k']] = kinds.get(r['k'], 0) + 1
print('search-index.js written: %d records, %.0f KB' % (len(records), len(out) / 1024))
for k, v in sorted(kinds.items(), key=lambda x: -x[1]):
    print('  %-10s %d' % (k, v))
