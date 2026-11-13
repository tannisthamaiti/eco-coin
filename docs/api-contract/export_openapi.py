"""Write one OpenAPI 3.1 file per service into ./openapi/.

    pip install -r requirements.txt
    python export_openapi.py
    uvicorn ecocoin_api:app      # or verifier_trial:app, help_chat:app  -> /docs
"""
import json
import pathlib

import ecocoin_api
import help_chat
import verifier_trial

out = pathlib.Path(__file__).parent / "openapi"
out.mkdir(exist_ok=True)
for name, mod in [("ecocoin-api", ecocoin_api), ("verifier-trial", verifier_trial), ("help-chat", help_chat)]:
    spec = mod.app.openapi()
    (out / f"{name}.json").write_text(json.dumps(spec, indent=2, ensure_ascii=False) + "\n")
    print(f"{name}: {sum(len(v) for v in spec['paths'].values())} operations, {len(spec['paths'])} paths")
