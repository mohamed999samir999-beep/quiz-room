#!/usr/bin/env python3
"""Fill in `source` labels for questions that have none, without touching any
question that already carries one.

Labels come from the citation already recorded in the question's `why`
(addsource.label_and_url), so nothing is invented. Questions whose why has no
citation stay unlabelled and are counted by section.

Dry run by default; pass --yes to write questions.json.
"""
import json, sys
from collections import Counter
from pathlib import Path
from addsource import label_and_url

BANK = Path('/downloads/quiz-room/questions.json')

def main():
    write = '--yes' in sys.argv
    bank = json.loads(BANK.read_text(encoding='utf-8'))
    filled = Counter()
    still = Counter()
    changed = 0
    for q in bank:
        if q.get('source'):
            continue
        lab, url = label_and_url(q.get('why', ''))
        if lab:
            q['source'] = lab
            if url:
                q['sourceUrl'] = url
            filled[lab] += 1
            changed += 1
        else:
            still[q['category']] += 1
    have = sum(1 for q in bank if q.get('source'))
    print(f'filled {changed} | now with source {have} of {len(bank)}')
    for k, v in filled.most_common():
        print(f'  {v:5d}  {k}')
    print('still without source by section:', dict(still.most_common()))
    if write:
        BANK.write_text(json.dumps(bank, ensure_ascii=False, indent=1), encoding='utf-8')
        print('wrote', BANK)
    else:
        print('dry run - pass --yes to write')

main()
