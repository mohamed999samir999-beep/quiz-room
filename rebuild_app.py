#!/usr/bin/env python3
"""Rebuild the questions array in src/questions.ts from questions.json.

Keeps everything before `export const questions: Question[] = [` untouched, then
emits every bank question with sync_app.obj, then `];`. Guarantees the app and
the bank carry identical fields (including source and sourceUrl).
Dry run by default, --yes to write a backup and the new file.
"""
import json, re, sys, shutil
from pathlib import Path
from sync_app import obj

BANK = Path('/downloads/quiz-room/questions.json')
APP = Path('/downloads/quiz-app-src/src/questions.ts')
MARK = 'export const questions: Question[] = ['

def main():
    write = '--yes' in sys.argv
    bank = json.loads(BANK.read_text(encoding='utf-8'))
    src = APP.read_text(encoding='utf-8')
    idx = src.find(MARK)
    if idx < 0:
        raise SystemExit('marker not found')
    head = src[:idx + len(MARK)]
    body = '\n' + '\n'.join(obj(q) for q in bank) + '\n];\n'
    new = head + body
    n_src = sum(1 for q in bank if q.get('source'))
    print(f'bank {len(bank)} | with source {n_src} | new file {len(new)} chars')
    if write:
        shutil.copyfile(APP, str(APP) + '.bak')
        APP.write_text(new, encoding='utf-8')
        print('wrote', APP, '(backup .bak)')
    else:
        print('dry run - pass --yes to write')

main()
