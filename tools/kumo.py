"""One fixed CPU prediction for Gridline v3. Only receives 96 pre-auction rows."""
from pathlib import Path
import sys,os,hashlib,json,time
from unittest.mock import patch
import torch,sdm,pandas as pd,numpy as np
from huggingface_hub import hf_hub_download
REV='42d43f72723557a6efef7c52318a3833a8c99452'
SHA='745e0e5d97e4256d8a24cb61c2eecbd1128da6c83938c196b7589ea6f62e7421'
def table(x,names):
    df=pd.DataFrame(x,columns=names,dtype='float32')
    return sdm.TableTensor.from_pandas(df,stypes={k:'numerical' for k in df},device='cpu')
@torch.inference_mode()
def predict(rows,ctx):
    torch.set_num_threads(4)
    weight=os.environ.get('KUMO_PATH') or hf_hub_download('nvidia/Kumo-Tabular','large/regressor.pt',revision=REV)
    with open(weight,'rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=SHA:raise ValueError('Kumo checkpoint checksum')
    with patch('sdm.models.kumo.tabular.model.download_checkpoint',return_value=str(weight)):
        net=sdm.models.KumoTabular(task='regression',size='large',device='cpu')
    z=np.load(ctx,allow_pickle=False)
    cols=[f'f{i}' for i in range(40)]
    assert rows.shape==(96,146) and np.isfinite(rows).all() and z['x'].shape==(4032,40)
    torch.manual_seed(12)
    net.fit(x=table(z['x'],cols),y=table(z['y'],['y']),num_estimators=1)
    q=net.predict(table(rows[:,z['columns']],cols)).numerical
    assert q.shape==(96,999)
    offset=np.clip(rows[:,4].astype(float)+.25*rows[:,130],0,10000)
    result=np.clip(offset+q[:,499].cpu().numpy(),0,10000)
    assert np.isfinite(result).all()
    return result
if __name__=='__main__':
    start=time.monotonic()
    data=json.load(open(sys.argv[1]))
    values=predict(np.asarray(data['rows'],dtype='float32'),sys.argv[3] if len(sys.argv)>3 else Path(__file__).with_name('context-v3.npz'))
    print('Kumo Large verified and evaluated 96 blocks in',round(time.monotonic()-start,2),'s')
    if 'expected' in data:
        print('Max deviation from archived Kumo',max(abs(data['expected']-values)))
        np.testing.assert_allclose(values,data['expected'],atol=.01,rtol=0)
    Path(sys.argv[2]).write_text(json.dumps(dict(delivery=data.get('delivery'),kumo=values.tolist()),allow_nan=False))
