#!/usr/bin/env python3
"""Attach verified sources to specific questions by id.

Input: JSON list of {id, source, sourceUrl}. Only fills questions that have no
source yet; refuses unknown ids. Dry run by default, --yes to write.
"""
import json, sys
from pathlib import Path
BANK = Path('/downloads/quiz-room/questions.json')

def main():
    if len(sys.argv) < 2:
        raise SystemExit('usage: setsources.py FILE.json [--yes]')
    rows = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    write = '--yes' in sys.argv
    bank = json.loads(BANK.read_text(encoding='utf-8'))
    by_id = {q['id']: q for q in bank}
    applied, skipped = 0, []
    for r in rows:
        q = by_id.get(r['id'])
        if q is None:
            raise SystemExit(f"unknown id {r['id']}")
        if q.get('source'):
            skipped.append(r['id']); continue
        q['source'] = r['source']
        if r.get('sourceUrl'):
            q['sourceUrl'] = r['sourceUrl']
        applied += 1
    print(f'applied {applied}, skipped (already had source) {len(skipped)}')
    if write:
        BANK.write_text(json.dumps(bank, ensure_ascii=False, indent=1), encoding='utf-8')
        print('wrote', BANK)
    else:
        print('dry run - pass --yes to write')

main()
