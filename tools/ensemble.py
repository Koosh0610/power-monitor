"""Export the locked discovery pair, its upstream regressions and prediction-time history."""
from pathlib import Path
import sys, json, base64, gzip, holidays
import numpy as np,pandas as pd,lightgbm as lgb
from safetensors.numpy import load_file
P=Path('private');P.mkdir(exist_ok=True)
F=Path('../forecasting').resolve()
R=F/'regional'; O=F/'discovery/results'
sys.path[:0]=[str(R/'demand'),str(R/'renewables'),str(R/'weather'),str(F/'extension'),str(F/'discovery')]
import forecast as dem, peak, build as renew, states, features
from market.market import panels,inputs
from sklearn.linear_model import Ridge
def b64(a):return base64.b64encode(np.asarray(a,dtype='<f4').tobytes()).decode()
def trees(path):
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
    return [convert(t) for t in lgb.Booster(model_file=str(path)).dump_model()['tree_info']]
def read(p):return pd.read_csv(p,index_col=[0,1],parse_dates=[0])
def dump(name,data):(P/name).write_text(json.dumps(data,allow_nan=False,separators=(',',':')))
def linear(model):
    return [model.coef_.tolist(),np.atleast_1d(model.intercept_).tolist()]
def regressions():
    # Capture the final fitted regressions from the archived training recipes.
    y,g=dem.load()
    original=np.linalg.solve
    saved={}
    def record(a,b):
        c=original(a,b)
        if c.shape==(32,37,1):saved['load']=c[:,:,0].tolist()
        return c
    np.linalg.solve=record
    try:dem.fit(y,g,dem.weather(True))
    finally:np.linalg.solve=original
    assert 'load' in saved
    orig=Ridge.fit;fits=[]
    def grab(self,*a,**kw):
        obj=orig(self,*a,**kw);fits.append(obj);return obj
    Ridge.fit=grab
    try:
        peak.forecast(peak.peak_observed(),*peak.inputs())
        assert len(fits)%5==0
        saved['peak']=[linear(x) for x in fits[len(fits)//5-1::len(fits)//5]]
        obs,_=renew.observations()
        raw=renew.archived(48)
        supplied=pd.read_csv(R/'weather/state_daily.csv.gz',parse_dates=['delivery_date'])
        pipe=renew.make_pipeline
        def capture(*arg):
            global last
            last=pipe(*arg);return last
        renew.make_pipeline=capture
        for k in ['solar','wind']:
            key='wind_ms' if k=='wind' else 'ghi_wm2'
            wide=supplied.pivot(index='delivery_date',columns='state',values=key).dropna(axis=1,how='all').reindex(renew.IDX)
            saved['resourceOrder']=[states.ORDER.index(s) for s in wide.columns]
            for prefix,extra in [('basic',None),('wide',wide)]:
                renew.predict(obs[k],renew.weather(raw[k],k),k,extra)
                saved[prefix+k]=[last[0].mean_.tolist(),last[0].scale_.tolist(),*linear(last[1])]
    finally:Ridge.fit=orig
    return saved
def context(x):
    a=regressions()
    a.update(states=list(dem.ST),cities=states.ORDER,regions=[dem.REG.index(dem.REGION[k]) for k in dem.ST],
             extraSites=[list(s[1:]) for s in states.SITES.values()])
    cal=lambda code:holidays.country_holidays('IN',subdiv=code,years=range(2025,2029))
    a['holidays']={c:[str(d) for d in cal(c)] for c in set(dem.ST.values())|{'TG'}}
    a['holidays']['in']=[str(d) for d in cal(None)]
    a['codes']=list(dem.ST.values())
    dates=x.index.get_level_values(0).unique()
    z=read(F/'extension/weather48/features.csv').loc[x.index]
    mk=panels(x.index,*inputs())['local_rtm']
    p=x.price_1.values.reshape(-1,96)
    pad=np.pad(p,((0,0),(2,2)),mode='edge')
    smooth=np.mean([pad[:,i:i+96] for i in range(5)],axis=0)
    cols=[x.price_1/1400,smooth.ravel()/2300,x.normalized_gap*4,x.daily_gap*5,x.rtm_spread_8h/1500,
        x.cap_rate_7*1.3,x.ramp_1h/5000,x.weekend_change*1.3,x.is_sunday*1.4,x.holiday_ramp*1.1,
        x.state_holiday_share*2,x.we_stressed,z.wx48_change_wind80_ms/2,z.wx48_change_ghi_wm2/180,x.solar_proxy*1.7,
        2*mk.mk_rtm_local,mk.mk_rtm_basis.clip(-4000,4000)/3000,x.bal_delta_gw/10,x.bal_avg_delta_gw/20,x.bal_weekly/36,x.bal_peak_delta/20]
    memory=np.column_stack(cols).reshape(-1,96,21)
    assert np.isfinite(memory[-305:]).all()
    def daily(file):return pd.read_csv(R/file,index_col=0,parse_dates=[0]).loc[dates]
    old=daily('renewables/daily.csv');wide=daily('renewables/sixteen_sites.csv')
    peaks=daily('demand/peak_forecasts.csv').total/1000
    h=(np.arange(96)+.5)/4
    c=np.exp(-.5*((h-19.5)/2)**2)-.94*np.exp(-.5*((h-4)/2.75)**2)+.27*np.exp(-.5*((h-10)/1.9)**2)
    c=(c-c.mean())/(c.max()-c.mean())
    e=x.energy.values[::96]/24
    net=e[:,None]+(peaks.values-e)[:,None]*c-read(R/'renewables/features.csv.gz').re_gw.values.reshape(-1,96)
    a['history']={}
    for i in range(-305,0):
        a['history'][str(dates[i].date())]=dict(m=b64(memory[i]),p=p[i].tolist())
        if i>=-32:a['history'][str(dates[i].date())].update(net=net[i].tolist(),peak=peaks.iloc[i],proxy=x.net_gw_proxy.values.reshape(-1,96)[i].tolist(),wide=wide.iloc[i].tolist())
    a['windOrder']=list(wide.columns)
    data=F/'tuning/grid/study1_daily.csv'
    gt=pd.read_csv(data,parse_dates=[0],index_col=0).tail(390)
    keep=[f'{k}_{r}_{u}' for k,u in [('energy_met','mu'),('wind_gen','mu'),('solar_gen','mu'),('evening_peak_demand','mw')] for r in dem.REG+['total'] if f'{k}_{r}_{u}' in gt]
    a['grid']=json.loads(gt[keep].rename(index=lambda d:str(d.date())).to_json(orient='index'))
    yt=dem.load()[0].dropna(how='all').tail(60)
    a['state']=json.loads(yt.rename(index=lambda d:str(d.date())).to_json(orient='index'))
    sc=pd.read_csv(R/'renewables/scada.csv.gz')
    a['scada']={d:tab[['wind_mw','solar_mw']].values.tolist() for d,tab in sc.tail(96*26).groupby('date') if len(tab)==96 and tab[['wind_mw','solar_mw']].notna().all().all()}
    return a
def run():
    x,_,y=features.build(['weather','rtm'])
    x=pd.concat([x,read(R/'results/regional_inputs.csv.gz'),read(O/'locked_features.csv.gz')],axis=1).astype('float32')
    scale=pd.read_csv(O/'discovery_scale.csv',index_col=0)
    assert x.columns.equals(scale.index)
    print('Building upstream models',flush=True)
    ctx=context(x)
    print('Exporting pair',flush=True)
    quant=[5,15,25,35,45,50,60,70,80,90,95,99]
    net={'prob':trees(R/'results/classifier.txt'),**{'q'+str(i):trees(O/f'q{q}.txt') for i,q in enumerate(quant)}}
    nn=[{k:b64(v) for k,v in load_file(O/f'discovery_w96_l4_{seed}.safetensors').items()} for seed in (2024,2025,2026)]
    pack=dict(version='pair-01',scale=scale.values.tolist(),columns=list(x),net=net,models=nn,context=ctx)
    ref=read(O/'prices_paise.csv.gz')
    pred=read(R/'results/probability.csv.gz')
    assert ref.index.equals(x.index[-len(ref):]) and pred.index.equals(ref.index)
    pack['archive']={str(d.date()):dict(kind='pair',type='Replay',previous=x.loc[d,'price_1'].values.tolist(),actual=(a.actual*10).round(3).tolist(),
        curve=[[round(v*10,6),None,None,round(p,8)] for v,p in zip(a.pair_tuned,pred.loc[d,'prob'])]) for d,a in ref.groupby(level=0)}
    if (P/'model.json').exists():
        fallback=json.loads((P/'model.json').read_text())
        fallback.pop('archive',None)
        pack['fallback']=fallback
    dump('ensemble.json',pack)
    x.iloc[-len(ref):].values.astype('<f4').tofile(P/'pair-x.bin')
    np.column_stack([ref.cap_tuned,ref.new_gpu,ref.pair_tuned,pred.prob]).astype('<f8').tofile(P/'pair-ref.bin')
    print('Saved',len(ref),flush=True)
if __name__=='__main__':run()
