#!/usr/bin/env python3
"""Rebuild the generated '-pos' position questions from Arabic Wikipedia.
Keeps only people whose page states a football position, rewrites the question
from that statement, attaches the source, and drops everyone else."""
import json,hashlib,urllib.parse
from pathlib import Path
BANK=Path('/downloads/quiz-room/questions.json')
DEC=Path('/downloads/quiz-room/tmp/pos_decisions4.json')
POSITIONS=['حارس مرمى','مدافع','لاعب وسط','جناح','مهاجم']
def url(title): return 'https://ar.wikipedia.org/wiki/'+urllib.parse.quote(title.replace(' ','_'))
def main():
    bank=json.loads(BANK.read_text(encoding='utf-8'))
    dec=json.loads(DEC.read_text(encoding='utf-8'))
    out=[]; kept=[]; dropped=[]
    for q in bank:
        d=dec.get(q['id'])
        if not d or '-pos' not in q['id']:
            out.append(q); continue
        if not d['pos']:
            dropped.append({'id':q['id'],'name':d['name'],'reason':d['reason']}); continue
        name=d['name']; pos=d['pos']
        others=[p for p in POSITIONS if p!=pos]
        h=int(hashlib.sha1(q['id'].encode()).hexdigest(),16)
        pick=[others[(h>>(4*i))%len(others)] for i in range(3)]
        seen=[]; 
        for p in pick:
            if p not in seen: seen.append(p)
        i=0
        while len(seen)<3:
            cand=others[(h>>(4*i))%len(others)]
            if cand not in seen: seen.append(cand)
            i+=1
        opts=seen[:3]
        at=h%4
        opts.insert(at,pos)
        nq=dict(q)
        nq['q']=f"اللاعب {name} بيلعب في أنهي مركز؟"
        nq['options']=opts
        nq['answer']=at
        nq['why']=f"{name} بيلعب في مركز {pos} حسب ويكيبيديا العربية."
        nq['source']='ويكيبيديا العربية'
        nq['sourceUrl']=url(name)
        nq.pop('accepts',None)
        nq.pop('kind',None)
        out.append(nq); kept.append({'id':q['id'],'name':name,'pos':pos,'category':q['category']})
    BANK.write_text(json.dumps(out,ensure_ascii=False,indent=1),encoding='utf-8')
    Path('/downloads/quiz-room/tmp/pos_rebuilt.json').write_text(json.dumps({'kept':kept,'dropped':dropped},ensure_ascii=False,indent=1),encoding='utf-8')
    print(f'bank {len(bank)} -> {len(out)} | rebuilt {len(kept)} | dropped {len(dropped)}')
    from collections import Counter
    print('kept by section',Counter(k['category'] for k in kept))
    print('dropped by reason',Counter(x['reason'] for x in dropped))
main()
