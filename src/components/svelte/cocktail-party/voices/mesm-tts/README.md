# mesm-tts

The parts of [mesm-tts](https://huggingface.co/mesmertech/mesm-tts) by
mesmer.tools that the cocktail party runs, at revision
`40a3b2aa25ac9f1eea64b7ecb1da39891590820e`. Apache-2.0: see `LICENSE` and
`NOTICE`.

| here                                                           | there              |
| -------------------------------------------------------------- | ------------------ |
| `pdn.wasm`, `pdn-relaxed.wasm`                                 | `web/pv/engine/`   |
| `misaki_lite.mjs`, `plx2.mjs`, `misaki.js`, `espeak_chain.mjs` | `web/v3/frontend/` |
| `plx2_nn.wasm`, `us.plx2`, `tokenizer.json`                    | `web/v3/frontend/` |

The files are unmodified (`pdn-relaxed.wasm` is `pdn_r.wasm`). `../engine.ts` is
a typed rewrite of `web/pv/engine/pdn.mjs`. The voices themselves are fetched
from Hugging Face at the same revision. eSpeak NG, which upstream can load for
unknown words, isn't used.
