#!/usr/bin/env python3
"""Export the live question bank (src/questions.ts in the game project) to JSON
so the room server reads exactly the same questions the app uses.

The TS file is written by us in a fixed shape, so this is a small literal reader:
every question is an object with single-quoted strings, no escaped quotes.
"""
import json
import re
import sys
from pathlib import Path

SRC = Path('/downloads/quiz-game/src/questions.ts')
OUT = Path('/downloads/quiz-room/questions.json')


def read_string(text, i):
    assert text[i] == "'", text[i:i + 40]
    i += 1
    buf = []
    while text[i] != "'":
        buf.append(text[i])
        i += 1
    return ''.join(buf), i + 1


def read_list(text, i):
    assert text[i] == '['
    i += 1
    items = []
    while True:
        while text[i] in ' \n,':
            i += 1
        if text[i] == ']':
            return items, i + 1
        value, i = read_string(text, i)
        items.append(value)


def parse_questions(text):
    out = []
    for match in re.finditer(r"\{\s*\n\s*id: '", text):
        start = text.rindex('{', 0, match.end())
        i = start + 1
        item = {}
        while True:
            while text[i] in ' \n,':
                i += 1
            if text[i] == '}':
                break
            m = re.match(r"([A-Za-z]+)\s*:\s*", text[i:])
            assert m, text[i:i + 40]
            key = m.group(1)
            i += m.end()
            if text[i] == "'":
                value, i = read_string(text, i)
            elif text[i] == '[':
                value, i = read_list(text, i)
            elif text[i:i + 4] == 'true':
                value, i = True, i + 4
            elif text[i:i + 5] == 'false':
                value, i = False, i + 5
            else:
                number = re.match(r"-?\d+", text[i:]).group(0)
                value, i = int(number), i + len(number)
            item[key] = value
        out.append(item)
    return out


def main():
    text = SRC.read_text(encoding='utf-8')
    items = parse_questions(text)
    ids = [q['id'] for q in items]
    assert len(ids) == len(set(ids)), 'duplicate ids'
    texts = [q['q'] for q in items]
    assert len(texts) == len(set(texts)), 'duplicate question text'
    for q in items:
        assert q['category'] and q['difficulty'] and q['q'] and q['why'], q['id']
        assert 0 <= q['answer'] < len(q['options']), q['id']
        assert len(q['options']) == 4 or q.get('kind') == 'typed', q['id']
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(items, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'wrote {len(items)} questions to {OUT}')


if __name__ == '__main__':
    sys.exit(main())
