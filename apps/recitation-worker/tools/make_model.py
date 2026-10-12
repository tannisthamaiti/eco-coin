"""Build the int8 alignment model the worker loads.

Downloads Meta's MMS forced-alignment model through torchaudio, quantises its Linear layers to
int8 and saves the whole module. Run it on a machine with ~2.5 GB free RAM (NOT the 4 GB server:
quantising holds both copies at once), with the SAME torch/torchaudio versions as the worker
image (requirements.txt), then copy the file to the server's model folder.

    python tools/make_model.py mms_fa_int8.pt
"""
import sys

import torch
import torchaudio
from torch.nn.utils import parametrize

out = sys.argv[1] if len(sys.argv) > 1 else "mms_fa_int8.pt"
model = torchaudio.pipelines.MMS_FA.get_model(with_star=False).eval()

# The positional convolution uses weight_norm, which cannot be pickled as a whole module.
# Folding it into a plain weight gives the same outputs.
for mod in model.modules():
    if parametrize.is_parametrized(mod):
        for name in list(mod.parametrizations.keys()):
            parametrize.remove_parametrizations(mod, name, leave_parametrized=True)
    for attr in ("_load_state_dict_pre_hooks", "_state_dict_hooks", "_state_dict_pre_hooks", "_load_state_dict_post_hooks"):
        hooks = getattr(mod, attr, None)
        if hooks:
            hooks.clear()

q = torch.ao.quantization.quantize_dynamic(model, {torch.nn.Linear}, dtype=torch.qint8)
torch.save(q, out)

x = torch.randn(1, 32000)
with torch.inference_mode():
    same = torch.allclose(q(x)[0], torch.load(out, weights_only=False)(x)[0])
print(f"saved {out}; reload identical: {same}; torch {torch.__version__}, torchaudio {torchaudio.__version__}")
