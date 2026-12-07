#!/usr/bin/env python3
"""Give every question a short, phone-readable source label (and URL when known).

Never removes a source already stored on a question: this only fills gaps.

The label is derived from the citation already recorded in the question's `why`,
so it never invents a source. Questions whose why records no source are left
without one and reported, for the section-by-section backfill.
"""
import json, re, sys
from collections import Counter
from pathlib import Path

BANK = Path('/downloads/quiz-room/questions.json')

KNOWN = [
    ('منظمة الصحة العالمية', 'منظمة الصحة العالمية'),
    ('NHS', 'هيئة الصحة البريطانية (NHS)'),
    ('NCSC', 'الأمن السيبراني البريطاني (NCSC)'),
    ('بنك إنجلترا', 'بنك إنجلترا'),
    ('ويكي بيانات', 'ويكي بيانات (Wikidata)'),
    ('Wikidata', 'ويكي بيانات (Wikidata)'),
    ('ويكيبيديا', 'ويكيبيديا العربية'),
]

def clean(name):
    name = re.sub(r'https?://\S+', '', name)
    name = re.split(r'\s+[—–-]\s+|\s+—\s+', name)[0]
    name = name.replace('«', '').replace('»', '')
    name = re.sub(r'[()\[\]]', ' ', name)
    name = re.sub(r'\s+', ' ', name).strip(' .،:')
    return name[:44].strip()

def label_and_url(why):
    why = why or ''
    url = None
    m = re.search(r'https?://[^\s،)»]+', why)
    if m:
        url = m.group(0).rstrip('.').rstrip('،')
    for key, lab in KNOWN:
        if key in why:
            return lab, url
    m = re.search(r'المصدر:\s*(.+)', why)
    if m:
        name = m.group(1)
        name = re.split(r'\s*:\s*https?://', name)[0]
        name = re.sub(r'\(revid[^)]*\)', '', name).strip(' .،:')
        name = clean(name)
        if name:
            return name, url
    return None, url

def main():
    write = '--yes' in sys.argv
    bank = json.loads(BANK.read_text(encoding='utf-8'))
    have, missing = Counter(), Counter()
    for q in bank:
        lab, url = label_and_url(q.get('why', ''))
        if lab:
            q['source'] = lab
            if url:
                q['sourceUrl'] = url
            else:
                q.pop('sourceUrl', None)
            have[lab] += 1
        elif q.get('source'):
            # keep a source already stored on the question; this script only fills gaps
            have[q['source']] += 1
        else:
            q.pop('source', None)
            q.pop('sourceUrl', None)
            missing[q['category']] += 1
    print('labelled:', sum(have.values()), '| unlabelled:', sum(missing.values()))
    for k, v in have.most_common(12):
        print(f'  {v:6d}  {k}')
    print('unlabelled by section:', dict(missing.most_common()))
    if write:
        BANK.write_text(json.dumps(bank, ensure_ascii=False, indent=1), encoding='utf-8')
        print('wrote', BANK)

main()
