#!/usr/bin/env python3
"""Reconcile src/questions.ts with the bank (questions.json).

Inserts any bank question whose id is missing from the app, in the app's own
object format, just before the closing `];` of the questions array.
Dry run by default; pass --yes to write.
"""
import json, re, sys, pathlib

BANK = pathlib.Path('/downloads/quiz-room/questions.json')
APP = pathlib.Path('/downloads/quiz-app-src/src/questions.ts')

def lit(s):
    s = s.replace('\r', ' ').replace('\n', ' ')
    while '  ' in s:
        s = s.replace('  ', ' ')
    if "'" in s or '\\' in s:
        raise SystemExit(f'refusing: quote or backslash in {s!r}')
    return "'" + s + "'"

def obj(q):
    lines = ['    {',
             f"        id: {lit(q['id'])},",
             f"        category: {lit(q['category'])},",
             f"        difficulty: {lit(q['difficulty'])},",
             f"        q: {lit(q['q'])},",
             "        options: [" + ', '.join(lit(o) for o in q['options']) + "],",
             f"        answer: {int(q['answer'])},",
             f"        why: {lit(q['why'])},"]
    if q.get('kind') == 'typed':
        lines.append("        kind: 'typed',")
    if q.get('accepts'):
        lines.append("        accepts: [" + ', '.join(lit(a) for a in q['accepts']) + "],")
    if q.get('source'):
        lines.append(f"        source: {lit(q['source'])},")
    if q.get('sourceUrl'):
        lines.append(f"        sourceUrl: {lit(q['sourceUrl'])},")
    lines.append('    },')
    return '\n'.join(lines)

def main():
    write = '--yes' in sys.argv
    raw = json.loads(BANK.read_text(encoding='utf-8'))
    bank = raw if isinstance(raw, list) else raw['questions']
    src = APP.read_text(encoding='utf-8')
    have = set(re.findall(r"id:\s*'([^']+)'", src))
    missing = [q for q in bank if q['id'] not in have]
    if not missing:
        print('app already in sync:', len(bank), 'questions')
        return
    idx = src.rstrip().rfind('];')
    if idx < 0:
        raise SystemExit('could not find closing ]; in questions.ts')
    block = '\n'.join(obj(q) for q in missing) + '\n'
    new = src[:idx] + block + src[idx:]
    print(f'bank {len(bank)} | app has {len(have)} | inserting {len(missing)}: '
          + ', '.join(q['id'] for q in missing[:6]) + ('...' if len(missing) > 6 else ''))
    if write:
        APP.write_text(new, encoding='utf-8')
        print('wrote', APP)
    else:
        print('dry run - pass --yes to write')

main()
