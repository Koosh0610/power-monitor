"""Train smaller numerical-only models using the exact browser feature builder."""
from pathlib import Path
import numpy as np,json,lightgbm as lgb
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
P=Path('private')
spec=json.loads((P/'spec.json').read_text())
p=np.fromfile(P/'panel.bin',dtype='float64').reshape(-1,spec['n'])
x,t,y=p[:,:-2],p[:,-1],p[:,-2]
dates=spec['dates']
n=dates.index('2025-07-01')*96
m=dates.index('2026-11-01')*96
assert len(y)-n==541*96 and m-n==46848
q=[.05,.1,.25,.5,.65,.8,.9,.96,.99]
def export(tree):
    nodes=[];leaves=[]
    def visit(s):
        if 'leaf_value' in s:leaves.append(s['leaf_value']);return -len(leaves)
        assert s['decision_type']=='<=' and s['missing_type']!='Zero'
        i=len(nodes);nodes.append(None)
        nodes[i]=[s['split_feature'],s['threshold'],visit(s['left_child']),visit(s['right_child']),int(s['default_left'])]
        return i
    visit(tree['tree_structure'])
    return [nodes,leaves]
def train(mode):
    z=x if mode=='full' else x[:,:spec['base']]
    cap=(y==10000); assert y.max()<=10000
    def fit(task):
        name,alpha=task
        prob=name=='prob'
        ix=np.ones(n,dtype=bool) if prob else ~cap[:n]
        labels=cap.astype(float) if prob else y-t
        model=lgb.train(dict(objective='binary' if prob else 'quantile',alpha=alpha or .5,seed=12,num_threads=2,verbosity=-1,force_col_wise=True,deterministic=True,
               num_leaves=24 if prob else 48,min_data_in_leaf=160,learning_rate=.045,lambda_l2=4,feature_fraction=.8 if prob else 1),
               lgb.Dataset(z[:n][ix],label=labels[:n][ix]),num_boost_round=160)
        pred=model.predict(z[n:],num_threads=2)
        print(mode,name,flush=True)
        return name,[export(a) for a in model.dump_model()['tree_info']],pred
    with ThreadPoolExecutor(3) as pool: fits=list(pool.map(fit,[('prob',None)]+[('q'+str(i),v) for i,v in enumerate(q)]))
    pr=fits[0][2]
    values=np.sort(np.clip(np.column_stack([a[2] for a in fits[1:]])+t[n:,None],0,10000),axis=1)
    def predict(level):
        return np.array([10000 if risk>=1-level else np.interp(level/(1-risk),q,row) for risk,row in zip(pr,values)])
    point,low,high=predict(.5),predict(.1),predict(.9)
    score={}
    for window,sl in [('main',slice(0,m-n)),('later',slice(m-n,None))]:
        yy=y[n:][sl]
        score[window]=dict(mae=float(abs(yy-point[sl]).mean()/10),coverage=float(np.mean((low[sl]<=yy)&(high[sl]>=yy))),days=len(yy)//96)
    print(mode,score,flush=True)
    return {name:trees for name,trees,pred in fits},score,np.column_stack([point,low,high,pr])
bundle={'version':'grid-01','models':{},'metrics':{},'quantiles':q,'trainedThrough':'2025-06-30'}
for mode in ['full','dam']:
    bundle['models'][mode],bundle['metrics'][mode],v=train(mode)
    np.savetxt(P/(mode+'-verify.csv'),v,delimiter=',')
    if mode=='full':
        bundle['archive']={d:{'curve':v[i*96:i*96+96].round(6).tolist(),'actual':y[n+i*96:n+i*96+96].tolist(),'previous':t[n+i*96:n+i*96+96].tolist(),'kind':'full','type':'Replay'} for i,d in enumerate(dates[n//96:])}
(P/'model.json').write_text(json.dumps(bundle,separators=(',',':'),allow_nan=False))
