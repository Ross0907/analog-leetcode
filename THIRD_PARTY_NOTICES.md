# Third-party notices

AnaCode includes or references software, artwork and published model data from multiple projects. The root [MIT License](LICENSE) covers AnaCode-authored material for which the project owns the necessary rights; it does not relicense third-party software, embedded simulator artifacts, fonts, models, or externally referenced projects.

`package-lock.json` is the versioned inventory of installed npm packages for this snapshot.

## Direct runtime dependencies

The primary schematic editor and live solver are the self-hosted [CircuitJS1](https://github.com/pfalstad/circuitjs1) build pinned at `5bdb1296ce6a82f79515f4f1dd1b9a86e03236f7`, licensed GPL-2.0-or-later. Its complete upstream source, GPL integration patch, build script, license texts and compiled-asset inventory are distributed in `public/circuitjs/` and linked from its `NOTICE.html`. The root MIT license does not apply to that distribution. The JavaScript adapter exposes existing native solver and editor state; it does not replace the upstream electrical implementation.

| Component | Pinned version | License / status | Upstream |
|---|---:|---|---|
| `@xyflow/react` | 12.11.6 | MIT | [xyflow/xyflow](https://github.com/xyflow/xyflow) |
| `@tisoap/react-flow-smart-edge` | 5.0.0 | MIT | [Tisoap/react-flow-smart-edge](https://github.com/Tisoap/react-flow-smart-edge) |
| `@spice-ts/core` | 0.4.0 | MIT | [mfiumara/spice-ts](https://github.com/mfiumara/spice-ts) |
| `eecircuit-engine` | 1.8.0+anacode.1 | MIT wrapper; ngspice BSD/LGPL and Berkeley BSIM conditions apply to embedded components | [eelab-dev/EEcircuit-engine](https://github.com/eelab-dev/EEcircuit-engine) |
| `react` / `react-dom` | 19.3.0 | MIT | [facebook/react](https://github.com/facebook/react) |
| `drizzle-orm` | 0.45.2 | Apache-2.0 | [drizzle-team/drizzle-orm](https://github.com/drizzle-team/drizzle-orm) |
| `lucide-react` | 1.45.0 | ISC | [lucide-icons/lucide](https://github.com/lucide-icons/lucide) |
| `zod` | 4.6.5 | MIT | [colinhacks/zod](https://github.com/colinhacks/zod) |
| `vinext` | 1.0.0-beta.9 | MIT | [cloudflare/vinext](https://github.com/cloudflare/vinext) |
| `@supabase/ssr` | 0.12.7 | MIT | [supabase/ssr](https://github.com/supabase/ssr) |
| `@supabase/supabase-js` | 2.117.2 | MIT | [supabase/supabase-js](https://github.com/supabase/supabase-js) |
| `fft.js` | 4.0.4 | MIT | [indutny/fft.js](https://github.com/indutny/fft.js) |

The UI uses Geist and Geist Mono through framework font tooling. Geist is distributed under the SIL Open Font License 1.1; upstream information is available from [vercel/geist-font](https://github.com/vercel/geist-font).

Build, test, lint, TypeScript, Vite, Wrangler, Cloudflare, Drizzle Kit, Tailwind, and related packages are development dependencies. Their exact versions and transitive dependency graph are recorded in `package-lock.json`.

## EEcircuit Engine and ngspice

AnaCode installs `eecircuit-engine@1.8.0+anacode.1` from `vendor/eecircuit-engine`. This local package retains the upstream 1.8.0 API and builds ngspice 45.2 from pinned source with the upstream browser integration. The version's build metadata identifies this local build; it is not a separately published upstream release.

The source-built engine's embedded model library is `modelcard.CMOS90`. Its `N90` and `P90` entries correspond to the University of California BSIM4 4.8.1 benchmark cards, with the original wrapper's documented naming and formatting adaptations. They are generic benchmark models rather than a foundry PDK or silicon-signoff model. Unused model libraries from the registry package are omitted. The application also supplies the separately sourced standard device models listed below.

Exact runtime, WebAssembly, model and corresponding-source hashes are recorded in [docs/simulator-artifact-manifest.json](docs/simulator-artifact-manifest.json). The source-build evidence and release checks are maintained in [docs/simulator-provenance.md](docs/simulator-provenance.md).

The wrapper's MIT license is separate from ngspice's BSD and LGPL components, including KLU and numparam, and the Berkeley BSIM conditions. Complete license texts, source archives, modifications, build/relinking instructions and compiler records are distributed in [public/simulator/NOTICE.html](public/simulator/NOTICE.html), served at `/simulator/NOTICE.html`. Keep those materials with every hosted runtime. The root AnaCode MIT license does not supersede their conditions or restrict modification and debugging of the LGPL components.

Relevant upstream references include:

- [EEcircuit Engine](https://github.com/eelab-dev/EEcircuit-engine)
- [EEcircuit browser-engine build recipe](https://github.com/eelab-dev/EEcircuit-engine/blob/main/Docker/run.sh)
- [ngspice project](https://ngspice.sourceforge.io/)
- [ngspice COPYING](https://github.com/ngspice/ngspice/blob/master/COPYING)
- [ngspice developer licensing summary](https://ngspice.sourceforge.io/devel.html)

## KiCad symbol artwork

AnaCode includes 22 symbol graphics exported with the official KiCad 9.0.9 CLI from [KiCad Libraries](https://gitlab.com/kicad/libraries/kicad-symbols), release 9.0.9, commit `ad36cd14bcd1b1cd0484f629ccdd3481366f74f3`. Attribution belongs to the KiCad community. The redistributed source collection and derived SVGs retain **CC-BY-SA 4.0 with the KiCad library exception**; see [public/kicad/LICENSE.md](public/kicad/LICENSE.md). The root MIT license does not relicense these assets. This collection supplies fallback artwork alongside the default Analog Canvas textbook definitions.

The display variants hide reference/value fields and non-semantic pin labels; a temporary coordinate marker is removed after native export and SVG title timestamps are normalized. Original exports, unmodified library inputs, per-file hashes and pin coordinates accompany the collection. [KiCad credits](public/kicad/NOTICE.html), served at `/kicad/NOTICE.html`, links all 22 symbols and their sources, including the three-bar `power:GNDREF` reference ground. The editor derives separate presentation copies that omit optional transistor enclosures and external transistor leads, align the retained body to native terminals, omit the optional stroke crossing hollow diode bodies, and adjust light/dark colors/minimum stroke weight. Those adaptations preserve the upstream artwork attribution and license; the downloadable exports retain their recorded hashes. [docs/kicad-symbols.md](docs/kicad-symbols.md) records the reproducible export and verification evidence.

These assets supply presentation only. The `Amplifier_Operational:LM2904` unit-1 graphic does not make the simulated amplifier an LM2904 model, and the symbol artwork does not replace CircuitJS's solver or component models.

## Analog Canvas symbol definitions

Common schematic bodies and quick-palette previews use **19 actual symbol definitions** from the [Analog Canvas contributors](https://github.com/cascode-ai/analog-canvas/tree/85e6be67420a2395d5094325123b6debc1eb0286), pinned to `85e6be67420a2395d5094325123b6debc1eb0286`, under **AGPL-3.0-only**. The collection includes resistors, capacitors, large and compact inductors, diode and zener symbols, a single-cell battery, voltage/pulse/current sources, reference ground, NPN/PNP, NMOS/PMOS and narrow/wide-input op-amps. Source waveform indicators inside the generic source outline are application annotations; catalog bodies and their aspect ratios remain unchanged.

The [complete original generated catalog source](public/analog-canvas/source/razavi-catalog.generated.ts.txt), [selected definitions and original per-symbol provenance](public/analog-canvas/symbols.json), [license](public/analog-canvas/LICENSE.md), [presentation adapter](public/analog-canvas/renderer.js) and SVG previews are distributed in `public/analog-canvas/`. [Public credits](public/analog-canvas/NOTICE.html), served at `/analog-canvas/NOTICE.html`, link these materials. The adapter retains AGPL-3.0-only licensing; the root MIT license does not relicense this distribution.

The renderer uses the catalog's primitive coordinates and upstream default three-terminal MOS variants. It scales, rotates and reflects artwork onto native CircuitJS terminals. CircuitJS continues to own wiring, the electrical graph, serialization, component models and solving. [The generation/check script](scripts/build-analog-canvas-symbols.mjs) verifies the exact upstream catalog hash and reproduces the selected JSON and SVG previews; [integration details](docs/analog-canvas-symbols.md) describe the presentation adaptations.

## Standard SPICE device models

[public/spice-models/README.txt](public/spice-models/README.txt) records the sources and compatibility adaptations for six published device models, retrieved on 2026-10-02. The [model registry](lib/spice-model-library.ts) embeds the corresponding runtime parameter text and upstream source URLs; original files and comments remain publicly available at `/spice-models/`.

| Model | Source and attribution | Distributed material |
|---|---|---|
| LM741 | National Semiconductor macro-model, distributed by Texas Instruments as [SNOM211](https://www.ti.com/lit/zip/SNOM211) for the [LM741](https://www.ti.com/product/LM741) | [Original file and notice](public/spice-models/lm741.lib); [ngspice-compatible variant](public/spice-models/lm741-ngspice.lib) |
| 1N4148 | [ngspice basic model-parameter collection](https://ngspice.sourceforge.io/modelparams.html), retaining its measured-data and switching-recovery cautions | [Original parameter file](public/spice-models/1n4148.mod) |
| BC546B | Same ngspice collection; the file credits Philips SC04, *Small signal transistors 1991*, and identifies estimated/derived parameters | [Original parameter file](public/spice-models/bc546b.lib) |
| BC556B | Same ngspice collection; original catalogue metadata identifies Philips | [Original parameter file](public/spice-models/bc556b.lib); [ngspice-compatible variant](public/spice-models/bc556b-ngspice.lib) |
| IRFP240 / IRFP9240 | Same ngspice collection, using its published N/P-channel VDMOS parameter sets | [IRFP240](public/spice-models/irfp240.mod); [IRFP9240](public/spice-models/irfp9240.mod) |

The LM741 file preserves National Semiconductor's copyright and notice permitting copying and distribution for software support while prohibiting resale of the material. Those original terms apply to the model; AnaCode's MIT license does not replace them. The other original files are retained from the [ngspice basic model archive](https://ngspice.sourceforge.io/model-parameters/basic_models.7z), with their source comments and attributions. All redistributed model material is excluded from the root MIT grant.

The LM741 runtime variant expands two affine `POLY(1)` statements into algebraically equivalent linear controlled sources and independent offsets, enabling the model without XSPICE. The BC556B runtime variant removes only LTspice catalogue fields (`Vceo`, `Icrating`, `mfg`), preserving device-equation parameters. The registry omits comments and blank lines from these runtime variants; the original notices stay with the public files. Model selection applies to ngspice analysis; native CircuitJS measurements retain native device models. These nominal simulation models do not certify a manufactured device or all operating corners.

## HDL simulation, editing and waveforms

Icarus Verilog 14.0 (devel) is built from official source revision `c7530dbcc186de2f21eacde14fd28061b885924c` with the distributed AnaCode static-link patch, under GPL-2.0-or-later. Complete corresponding source, pinned build inputs, scripts and license notices accompany the engine at [public/hdl/icarus/](public/hdl/icarus/). The runner adapter retains GPL-2.0-or-later. VeriSim is acknowledged as an architectural reference; its prebuilt WASM is not the deployed artifact.

VCDrom 1.6.0 (WaveDrom contributors, MIT) supplies the unmodified VCD parser and waveform renderer. The AnaCode input wrapper is separate; the upstream analytics page is not distributed. Iosevka Drom retains SIL OFL 1.1. CodeMirror 6 (Marijn Haverbeke and contributors, MIT) supplies the HDL editor. [Deployed HDL notices](public/hdl/NOTICE.txt) link complete license texts, source materials and artifact inventory. EDA Playground and HDLBits are workflow references; the six AnaCode coding exercises are original. Yosys 0.71 (ISC) powers browser RTL elaboration through [YoWASP 0.71.1284](public/hdl/yosys/provenance.json). Project exports support native Yosys and GTKWave in OSS CAD Suite.

## AnaCode project code

AnaCode-authored source code is licensed under the repository's root [MIT License](LICENSE), subject to the exclusions described there for third-party material.

Copyright and license notices associated with third-party dependencies remain the property and responsibility of their respective authors and licensors.
