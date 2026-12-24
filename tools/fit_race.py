"""Refit frozen challengers using development rows only. Run from repository root."""
import sys, gzip, csv, json, hashlib
from pathlib import Path
import pandas as pd, numpy as np, lightgbm as lgb
F=Path(sys.argv[1]).resolve()
R=Path(sys.argv[2]).resolve()
private=Path('private/race')
private.mkdir(exist_ok=True,parents=True)
sys.path.insert(0,str(F/'extension'))
import features
end=pd.Timestamp('2025-06-30')
def count(start):return ((end-pd.Timestamp(start)).days+1)*96
def load(f,start):
    frame=pd.read_csv(f,nrows=count(start),parse_dates=[0],index_col=[0,1])
    assert frame.index.equals(pd.MultiIndex.from_product([pd.date_range(start,end),range(1,97)])),f
    return frame
src=load(F/'data/dam.csv','2022-04-01')
dates=pd.date_range('2023-04-01',end)
x,_,y=features.core(dates,src.loc['2023-04-01':].to_numpy(float).reshape(-1,96,4))
assert len(x)==792*96
for s,first in [('weather','2023-04-01'),('rtm','2023-01-03')]:
    x=x.join(load(F/'extension'/s/'features.csv',first).reindex(x.index).astype('float32'))
b=load(F/'discovery/results/locked_features.csv.gz','2023-05-01').astype('float32')
r=load(F/'regional/results/regional_inputs.csv.gz','2023-05-01').astype('float32')
frame=pd.concat([x,r,b],axis=1)
with gzip.open('docs/model/regional-v1.json.gz') as f:assert list(frame)==json.load(f)['columns']
old=pd.read_csv(R/'continuous/check353/earlier.csv.gz',index_col=[0,1],parse_dates=[0]).astype('float32')
old=old.drop(columns=old.filter(regex='^rtm_').columns)
assert old.shape==(367*96,78) and old.index[-1][0]<x.index[0][0]
params=json.loads((R/'continuous/environment.json').read_text())['parameters']
prior=x.price_1.to_numpy(float)
offset=np.clip(prior+.25*b.all_three_trim.to_numpy(),0,10000)
extra=np.column_stack([b.bal_delta_gw*x.normalized_gap,b.all_three_cap*b.bal_delta_gw,(10000-x.price_1)*b.all_three_cap]).astype('float32')
def convert(tree):
    nodes=[];leaves=[]
    def visit(s):
        if 'leaf_value' in s:leaves.append(s['leaf_value']);return -len(leaves)
        assert s['decision_type']=='<=' and s['missing_type']!='Zero'
        i=len(nodes);nodes.append(None)
        nodes[i]=[s['split_feature'],s['threshold'],visit(s['left_child']),visit(s['right_child']),int(s['default_left'])]
        return i
    visit(tree['tree_structure'])
    return [nodes,leaves]
models={}
check=[]
for name,regional,long,seed in [('v2',True,True,93),('short',False,False,13),('long',False,True,13)]:
    f=frame if regional else pd.concat([x,b],axis=1)
    data=np.column_stack((f.to_numpy('float32'),extra))
    target=y-offset
    weight=1.+.5*(prior>=9999.99)
    early=0
    if long:
        early=len(old)
        historical=np.column_stack([old.reindex(columns=f.columns).to_numpy('float32'),np.full((early,3),np.nan,'float32')])
        data=np.vstack([historical,data])
        target=np.r_[src.mcp_inr_mwh.loc[old.index].to_numpy()-old.price_1.to_numpy(float),target]
        weight=np.r_[1.+.5*(old.price_1.to_numpy(float)>=9999.99),weight]
    def fit(n):
        a=n+early
        cfg=dict(params,num_leaves=64,min_data_in_leaf=180,learning_rate=.06,feature_fraction=.8,feature_fraction_seed=seed)
        return lgb.train(cfg,lgb.Dataset(data[:a],label=target[:a],weight=weight[:a]),num_boost_round=160)
    # Reproduce the last complete archived fold before refitting to the cutoff.
    n=762*96 if regional else 701*96
    expected=(np.load(R/'continuous/check431/434-regional-11.npy') if regional else
              np.load(R/'history_002/plain_67296.npy') if long else np.load(R/'kumo_001/control-200-plain.npy').ravel()[-91*96:])
    pred=np.clip(offset[n:]+fit(n).predict(data[n+early:]),0,10000)
    print(name,'fold',n,'maximum price difference',abs(pred-expected.ravel()).max(),flush=True)
    np.testing.assert_allclose(pred,expected.ravel(),atol=.00001,rtol=0)
    model=fit(len(x))
    models[name]=[convert(t) for t in model.dump_model()['tree_info']]
    ids=np.arange(len(x)-96*6,len(x))
    check.append(np.clip(offset[ids]+model.predict(data[ids+early]),0,10000))
    print(name,'rows',len(target),'trees',len(models[name]),flush=True)
# Kumo uses only the 42-day numeric context and residual targets of the last eligible month boundary.
cols=(R/'kumo_001/features.txt').read_text().splitlines()
idx=[list(frame).index(k) for k in cols]
sel=np.r_[np.arange(15,127,4),np.arange(1,15)]
ix=np.sort((len(x)-sel[:,None]*96+np.arange(96)).ravel())
context=frame[cols].to_numpy('float32')
assert np.isfinite(context[ix]).all()
np.savez_compressed('tools/context-v3.npz',x=context[ix],y=(y-offset)[ix].astype('float32'),columns=idx)
# Seven-neighbour lookup expressed as prior price, normalized bid gap and price change.
def vector(a):return np.asarray(a,dtype='<f4').tobytes()
import base64
pool=np.column_stack([prior,x.normalized_gap,(y-prior)]).reshape(-1,96,3)
bundle={'id':'dam-01','through':'2025-06-30','trees':models,'pool':base64.b64encode(vector(pool)).decode()}
with gzip.GzipFile('docs/model/challengers-v1.json.gz','wb',mtime=0) as f:f.write(json.dumps(bundle,separators=(',',':'),allow_nan=False).encode())
test=frame.iloc[ids].to_numpy('float32')
assert np.isfinite(test).all()
(private/'reference.json').write_text(json.dumps({'x':test.tolist(),'expected':np.array(check).tolist(),'columns':idx}))
# June context for a native checkpoint parity test, never shipped.
june=np.load(R/'kumo_001/large-11.npz')
ii=june['context']
np.savez_compressed(private/'june.npz',x=context[ii],y=(y-offset)[ii].astype('float32'),columns=idx)
(private/'june.json').write_text(json.dumps({'rows':test[-96:].tolist(),'expected':june['kumo'][-96:].tolist()}))
print('done')
