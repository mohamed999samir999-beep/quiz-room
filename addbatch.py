#!/usr/bin/env python3
"""Add one verified batch to the bank, in both places, or refuse and explain.

Usage:
    python3 addbatch.py batch.json            # dry run: validate + report, writes nothing
    python3 addbatch.py batch.json --yes      # write into questions.json and the app's questions.ts

Why this exists: the old adder lived in a workspace that dies with its agent, and the
prefix collision (HANDOVER 5أ) came from a batch that shared an id prefix with an older one.
So this refuses on: duplicate id, duplicate question text, a near-duplicate of the same fact,
an id prefix already used by an older batch, and any apostrophe in a string (the TS file
cannot hold one).
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOM_JSON = Path('/downloads/quiz-room/questions.json')
APP_TS = Path('/downloads/quiz-app-src/src/questions.ts')

CATEGORIES = {
    'أفلام مصرية', 'أفلام عالمية', 'كرة قدم مصرية', 'كرة قدم عالمية', 'فلك', 'طقس',
    'معلومات عامة', 'مسلسلات مصرية', 'تاريخ مصر والآثار والفراعنة', 'جغرافيا',
    'حيوانات', 'اختراعات واكتشافات', 'مطربين ونجوم', 'نجوم كورة أجانب', 'دين',
    'معلومات مفيدة',
    'اسم الفيلم',
}
FROZEN = {'طقس', 'أفلام مصرية', 'أفلام عالمية'}
LEVELS = {'easy', 'medium', 'hard'}
REQUIRED = ('id', 'category', 'difficulty', 'q', 'options', 'answer', 'why')


def norm(text):
    t = str(text)
    t = re.sub(r'[«»"\'’]', '', t)
    t = re.sub(r'[إأآا]', 'ا', t)
    t = re.sub(r'[ىي]', 'ي', t)
    t = re.sub(r'[ةه]', 'ه', t)
    t = re.sub(r'[ًٌٍَُِّْـ]', '', t)
    t = re.sub(r'\s+', ' ', t)
    return t.strip()


def topic_key(q):
    """Same category + same answer + same topic = the same fact asked twice."""
    ans = q['options'][q['answer']] if not q.get('kind') == 'typed' else q.get('accepts', [''])[0]
    topic = ' '.join(re.findall(r'«([^»]+)»', q['q'])) or re.sub(r'[0-9]+', '#', norm(q['q']))
    return (q['category'], norm(ans), norm(topic))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    write = '--yes' in sys.argv
    if not args:
        print('usage: addbatch.py batch.json [--yes]')
        return 2
    batch = json.loads(Path(args[0]).read_text(encoding='utf-8'))
    bank = json.loads(ROOM_JSON.read_text(encoding='utf-8'))

    problems = []
    by_id = {q['id'] for q in bank}
    by_text = {norm(q['q']) for q in bank}
    by_topic = {topic_key(q) for q in bank}
    used_prefixes = {q['id'].split('-')[0] for q in bank}

    for n, q in enumerate(batch):
        where = f'#{n} ({q.get("id", "?")})'
        for field in REQUIRED:
            if field not in q:
                problems.append(f'{where}: missing {field}')
        if problems and problems[-1].startswith(where):
            continue
        if q['category'] not in CATEGORIES:
            problems.append(f'{where}: unknown category {q["category"]}')
        if q['category'] in FROZEN:
            problems.append(f'{where}: {q["category"]} is closed by Mohamed - no new questions')
        if q['difficulty'] not in LEVELS:
            problems.append(f'{where}: bad difficulty {q["difficulty"]}')
        if not str(q['why']).strip():
            problems.append(f'{where}: no source in why')
        if str(q['why']).startswith('http') or (q.get('sourceUrl') and not str(q['sourceUrl']).startswith('http')):
            problems.append(f'{where}: why and sourceUrl are swapped - why must be the sentence from the page, sourceUrl the link')
        if not isinstance(q['options'], list) or len(q['options']) != 4:
            problems.append(f'{where}: needs exactly 4 options')
        elif not (isinstance(q['answer'], int) and 0 <= q['answer'] < 4):
            problems.append(f'{where}: answer index out of range')
        elif len({norm(o) for o in q['options']}) != 4:
            problems.append(f'{where}: two options are the same thing')
        if q['id'] in by_id:
            problems.append(f'{where}: id already in the bank')
        if norm(q['q']) in by_text:
            problems.append(f'{where}: identical question already in the bank')
        if topic_key(q) in by_topic:
            problems.append(f'{where}: near-duplicate - same category, answer and topic already asked')
        for value in [q['q'], *q['options'], q['why'], q.get('source', ''), q.get('sourceUrl', '')] + list(q.get('accepts', [])):
            if "'" in str(value) or '\\' in str(value):
                problems.append(f'{where}: apostrophe or backslash in text, the TS file cannot hold it')
                break

    prefixes = Counter(q['id'].split('-')[0] for q in batch)
    for prefix in prefixes:
        if prefix in used_prefixes:
            problems.append(f'prefix {prefix}- already used by an older batch - pick a new one (HANDOVER 5أ)')

    if problems:
        print(f'REFUSED: {len(problems)} problems')
        for p in problems[:40]:
            print('  -', p)
        return 1

    print(f'OK: {len(batch)} questions, prefixes {dict(prefixes)}')
    print('by category:', dict(Counter(q['category'] for q in batch)))
    print('by difficulty:', dict(Counter(q['difficulty'] for q in batch)))
    print('bank after adding:', len(bank) + len(batch))
    if not write:
        print('dry run - nothing written (pass --yes to write)')
        return 0

    bank.extend(batch)
    ROOM_JSON.write_text(json.dumps(bank, ensure_ascii=False), encoding='utf-8')

    ts = APP_TS.read_text(encoding='utf-8')
    marker = ts.rindex('];')
    chunks = []
    for q in batch:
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
        if q.get('source'):
            fields.append(f"        source: '{q['source']}',")
        if q.get('sourceUrl'):
            fields.append(f"        sourceUrl: '{q['sourceUrl']}',")
        chunks.append('    {\n' + '\n'.join(fields) + '\n    },\n')
    ts = ts[:marker] + ''.join(chunks) + ts[marker:]
    APP_TS.write_text(ts, encoding='utf-8')
    print(f'wrote {len(bank)} questions to {ROOM_JSON}')
    print(f'wrote {len(batch)} to {APP_TS}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
