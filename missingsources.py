#!/usr/bin/env python3
"""List questions that still have no `source`, section by section, so the
backfill can be done in verifiable slices."""
import json, sys
from collections import Counter, defaultdict
from pathlib import Path
BANK = Path('/downloads/quiz-room/questions.json')

def main():
    section = sys.argv[1] if len(sys.argv) > 1 else None
    bank = json.loads(BANK.read_text(encoding='utf-8'))
    miss = [q for q in bank if not q.get('source')]
    if not section:
        c = Counter(q['category'] for q in miss)
        print('missing source:', len(miss), 'of', len(bank))
        for k, v in c.most_common():
            print(f'  {v:5d}  {k}')
        return
    rows = [q for q in miss if q['category'] == section]
    print(f'{section}: {len(rows)} without source')
    for q in rows:
        print(f"{q['id']}\t{q['q']}\t{q['options'][q['answer']]}")

main()
