#!/usr/bin/env python3
"""Take the two films sections out of the bank, or put them back exactly as they were.

    python3 films.py archive            # write archive/films-<date>.json from the current bank
    python3 films.py remove --yes       # drop the films sections from questions.json + the app's questions.ts
    python3 films.py restore --yes      # put them back from the newest archive file

Mohamed asked (7 Dec 2026) for أفلام مصرية and أفلام عالمية to leave the game, with a
restorable copy kept first. The archive holds the full question records, so restore is
byte-for-byte the same questions, same ids, same order.
"""
import json
import re
import sys
from datetime import date
from pathlib import Path

ROOM_JSON = Path('/downloads/quiz-room/questions.json')
APP_TS = Path('/downloads/quiz-app-src/src/questions.ts')
ARCHIVE_DIR = Path('/downloads/quiz-room/archive')
FILMS = ('أفلام مصرية', 'أفلام عالمية')


def newest_archive():
    files = sorted(ARCHIVE_DIR.glob('films-*.json'))
    if not files:
        raise SystemExit('no archive file - run: python3 films.py archive')
    return files[-1]


def ts_chunk(q):
    fields = [
        f"        id: '{q['id']}',",
        f"        category: '{q['category']}',",
        f"        difficulty: '{q['difficulty']}',",
        f"        q: '{q['q']}',",
        '        options: [' + ', '.join(f"'{o}'" for o in q['options']) + '],',
        f"        answer: {q['answer']},",
    ]
    if q.get('kind') == 'typed':
        fields.append("        kind: 'typed',")
        fields.append('        accepts: [' + ', '.join(f"'{a}'" for a in q['accepts']) + '],')
    fields.append(f"        why: '{q['why']}',")
    return '    {\n' + '\n'.join(fields) + '\n    },\n'


def split_ts(ts):
    """Return (head, blocks) where blocks are the question object chunks."""
    start = ts.index('export const questions: Question[] = [')
    body_start = ts.index('\n', start) + 1
    end = ts.rindex('];')
    body = ts[body_start:end]
    parts = re.split(r'(?m)^    \{\n', body)
    head_extra = parts[0]
    blocks = ['    {\n' + p for p in parts[1:]]
    return ts[:body_start], head_extra, blocks, ts[end:]


def block_id(block):
    m = re.search(r"^\s*id: '([^']+)',", block, re.M)
    return m.group(1) if m else None


def rewrite_categories(ts, remove):
    for cat in FILMS:
        if remove:
            ts = ts.replace(f"    | '{cat}'\n", '')
            ts = ts.replace(f"    '{cat}',\n", '')
        else:
            if f"    | '{cat}'\n" not in ts:
                ts = ts.replace("export type Category =\n", f"export type Category =\n    | '{cat}'\n", 1)
            if f"    '{cat}',\n" not in ts:
                ts = ts.replace('export const categories: Category[] = [\n',
                                f"export const categories: Category[] = [\n    '{cat}',\n", 1)
    return ts


def cmd_archive():
    bank = json.loads(ROOM_JSON.read_text(encoding='utf-8'))
    films = [{'i': i, 'q': q} for i, q in enumerate(bank) if q['category'] in FILMS]
    ARCHIVE_DIR.mkdir(exist_ok=True)
    path = ARCHIVE_DIR / f'films-{date.today().isoformat()}.json'
    path.write_text(json.dumps(films, ensure_ascii=False, indent=1), encoding='utf-8')
    films_only = [x['q'] for x in films]
    from collections import Counter
    print(f'archived {len(films)} questions to {path}')
    print(dict(Counter(q['category'] for q in films_only)))


def cmd_remove(write):
    bank = json.loads(ROOM_JSON.read_text(encoding='utf-8'))
    films = [q for q in bank if q['category'] in FILMS]
    ids = {q['id'] for q in films}
    kept = [q for q in bank if q['category'] not in FILMS]
    ts = APP_TS.read_text(encoding='utf-8')
    head, head_extra, blocks, tail = split_ts(ts)
    kept_blocks = [b for b in blocks if block_id(b) not in ids]
    dropped = len(blocks) - len(kept_blocks)
    print(f'bank {len(bank)} -> {len(kept)} (films {len(films)})')
    print(f'ts questions {len(blocks)} -> {len(kept_blocks)} (dropped {dropped})')
    if not write:
        print('dry run - nothing written (pass --yes)')
        return
    ROOM_JSON.write_text(json.dumps(kept, ensure_ascii=False), encoding='utf-8')
    body = head_extra + ''.join(kept_blocks)
    ts_new = rewrite_categories(head + body + tail, remove=True)
    APP_TS.write_text(ts_new, encoding='utf-8')
    print('written')


def cmd_restore(write):
    src = newest_archive()
    films = json.loads(src.read_text(encoding='utf-8'))
    bank = json.loads(ROOM_JSON.read_text(encoding='utf-8'))
    have = {q['id'] for q in bank}
    add = [x['q'] for x in films if x['q']['id'] not in have]
    print(f'restoring {len(add)} questions from {src.name} (bank {len(bank)} -> {len(bank) + len(add)})')
    if not write:
        print('dry run - nothing written (pass --yes)')
        return
    for x in films:
        q = x['q']
        if q['id'] in have:
            continue
        bank.insert(min(x['i'], len(bank)), q)
    ROOM_JSON.write_text(json.dumps(bank, ensure_ascii=False), encoding='utf-8')
    ts = APP_TS.read_text(encoding='utf-8')
    marker = ts.rindex('];')
    ts = ts[:marker] + ''.join(ts_chunk(q) for q in add) + ts[marker:]
    ts = rewrite_categories(ts, remove=False)
    APP_TS.write_text(ts, encoding='utf-8')
    print('written')


if __name__ == '__main__':
    mode = sys.argv[1] if len(sys.argv) > 1 else ''
    write = '--yes' in sys.argv
    if mode == 'archive':
        cmd_archive()
    elif mode == 'remove':
        cmd_remove(write)
    elif mode == 'restore':
        cmd_restore(write)
    else:
        print(__doc__)
        sys.exit(2)
