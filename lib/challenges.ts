import { practiceChallenges, type PracticeSolution } from "./practice-challenges";
import { converterChallenges, wiringChallenges } from "./converter-challenges";
import type { NativeAnalysisSettings } from "./circuitjs-analysis";
import type { DesignCheck } from "./design-checks";
import { expertChallenges } from "./expert-challenges";
import { applyCurriculumDefaults } from "./curriculum-defaults";
import { dynamicChallenges } from "./dynamic-challenges";
import { measurementChallenges } from "./measurement-challenges";

export type Difficulty = "Foundation" | "Intermediate" | "Advanced" | "Expert";
export type Domain = "DC" | "AC" | "Semiconductors" | "Op-amps" | "Digital";
export type JudgeKind = "voltage-divider" | "rc-low-pass" | "inverting-amplifier" | null;

export type Challenge = {
  id: number;
  slug: string;
  title: string;
  difficulty: Difficulty;
  domain: Domain;
  summary: string;
  objective: string;
  analysis: "Operating point" | "AC sweep" | "Transient" | "DC sweep";
  acceptance: number | null;
  attempts: number;
  xp: number;
  topics: string[];
  constraints: string[];
  starterNetlist: string;
  probe: string;
  judge: JudgeKind;
  available: boolean;
  nativeCircuit?: string;
  solution?: PracticeSolution;
  starterMode?: "connected" | "parts-only";
  recommendedProbes?: string[];
  wiringInstructions?: string[];
  prerequisites?: string[];
  reusableBlock?: { name: string; ports: string[]; description: string };
  recommendedBlocks?: string[];
  analysisDefaults?: Partial<NativeAnalysisSettings>;
  preferredInstrument?: 'scope' | 'logic' | 'dc';
  acquisitionMode?: 'restart-record' | 'live';
  designChecks?: DesignCheck[];
  blocks?: {
    title: string;
    stages: { name: string; detail: string }[];
    connections: { from: number; to: number; signal: string }[];
  };
};

export const challenges: Challenge[] = [
  {
    id: 1,
    slug: "precision-voltage-divider",
    title: "Precision voltage divider",
    difficulty: "Foundation",
    domain: "DC",
    summary: "Choose an E24 divider that produces a precise 1:2 ratio without wasting current.",
    objective: "Produce 2.50 V nominal from 5 V. The hidden judge varies the supply and checks E24 compliance, ratio error, source current, and resistor power.",
    analysis: "Operating point",
    acceptance: null,
    attempts: 0,
    xp: 120,
    topics: ["KCL", "Ohm's law", "Tolerance"],
    constraints: ["E24 values; 1 kΩ ≤ R1, R2 ≤ 1 MΩ", "R1/R2 tolerance corners: ±0.1%", "Worst-case ratio error ≤ 0.5%", "Supply current ≤ 1 mA", "Resistor power ≤ 250 mW"],
    starterNetlist: `V1 vin 0 DC 5\nR1 vin vout 10k\nR2 vout 0 10k\n.op\n.end`,
    probe: "vout",
    judge: "voltage-divider",
    available: true,
  },
  {
    id: 2,
    slug: "rc-cutoff-1khz",
    title: "A clean 1 kHz low-pass",
    difficulty: "Foundation",
    domain: "AC",
    summary: "Tune a first-order RC filter to its target corner while respecting source loading.",
    objective: "Place the −3 dB corner at 1.00 kHz. Hidden checks cover component range, loading, and the AC response around cutoff.",
    analysis: "AC sweep",
    acceptance: null,
    attempts: 0,
    xp: 140,
    topics: ["Impedance", "Bode plots", "Corner frequency"],
    constraints: ["1 kΩ ≤ R1 ≤ 100 kΩ", "1 nF ≤ C1 ≤ 1 µF", "R/C tolerance corners: ±0.5%", "Worst-case corner error ≤ 2%"],
    starterNetlist: `V1 vin 0 AC 1\nR1 vin vout 15.9k\nC1 vout 0 10n\n.ac dec 30 10 100k\n.end`,
    probe: "vout",
    judge: "rc-low-pass",
    available: true,
  },
  {
    id: 3,
    slug: "inverting-gain-stage",
    title: "Inverting gain stage",
    difficulty: "Intermediate",
    domain: "Op-amps",
    summary: "Set a precise closed-loop gain while balancing noise gain and input impedance.",
    objective: "Design an inverting stage with a gain of −10 V/V and at least 8 kΩ input impedance.",
    analysis: "Operating point",
    acceptance: null,
    attempts: 0,
    xp: 180,
    topics: ["Negative feedback", "Virtual ground", "Noise gain"],
    constraints: ["8 kΩ ≤ RIN ≤ 100 kΩ", "RF ≤ 1 MΩ", "RIN/RF tolerance corners: ±0.1%", "Worst-case gain error ≤ 1%"],
    starterNetlist: `V1 vin 0 DC 0.1\nRIN vin nsum 10k\nRF vout nsum 100k\nEOP vout 0 0 nsum 1000000\n.op\n.end`,
    probe: "vout",
    judge: "inverting-amplifier",
    available: true,
  },
  {
    id: 4,
    slug: "bjt-bias-across-beta",
    title: "BJT bias across β",
    difficulty: "Intermediate",
    domain: "Semiconductors",
    summary: "Bias a common-emitter stage that stays in its intended region across transistor spread.",
    objective: "Keep VCE centered and collector current stable while β varies from 80 to 240.",
    analysis: "Operating point",
    acceptance: null,
    attempts: 0,
    xp: 220,
    topics: ["Thevenin bias", "Active region", "Emitter degeneration"],
    constraints: ["4.0 V ≤ VCE ≤ 8.0 V", "1 mA ≤ IC ≤ 2.5 mA", "All resistor power < 100 mW"],
    starterNetlist: `VCC vcc 0 DC 12\nR1 vcc vb 68k\nR2 vb 0 15k\nRC vcc vc 3.3k\nRE ve 0 1k\nQ1 vc vb ve QNPN\n.model QNPN NPN(BF=120 VAF=100)\n.op\n.end`,
    probe: "vc",
    designChecks: [{ id: 'vce', label: 'Collector–emitter voltage at the selected β', node: 'vc', subtractNode: 've', analysis: 'dc', kind: 'sample', min: 4, max: 8, unit: 'V' }],
    judge: null,
    available: true,
  },
  {
    id: 5,
    slug: "diode-rectifier-ripple",
    title: "Rectifier ripple budget",
    difficulty: "Intermediate",
    domain: "Semiconductors",
    summary: "Size a reservoir capacitor for ripple without hiding diode peak-current stress.",
    objective: "For the 12 V peak, 50 Hz half-wave rectifier driving 1 kΩ through a 10 Ω source resistance, hold settled ripple below 250 mV and peak diode current below 3 A. Measure ripple during 400–500 ms, after startup. Start with 220 µF and increase the reservoir capacitor as needed.",
    analysis: "Transient",
    acceptance: null,
    attempts: 0,
    xp: 240,
    topics: ["Diodes", "Charge balance", "Ripple"],
    constraints: ["220 µF ≤ C1 ≤ 2200 µF", "Settled ripple ≤ 250 mV at a 1 kΩ load", "Peak diode current ≤ 3 A; retain the 10 Ω source resistance", "Use the selected educational rectifier model in SPICE; native live diode parameters differ"],
    starterNetlist: `VS in 0 SIN(0 12 50)\nRS in anode 10\nD1 anode out DMOD\nC1 out 0 220u\nRL out 0 1k\n.model DMOD D(IS=1e-14 N=1.8 RS=.04 CJO=35p TT=2u BV=100 IBV=5u)\n.tran 20u 500m\n.end`,
    designChecks: [
      { id: 'ripple', label: 'Settled output ripple', node: 'out', analysis: 'transient', kind: 'peak-to-peak', from: .4, to: .5, min: 0, max: .25, unit: 'Vpp' },
      { id: 'surge', label: 'Peak rectifier drive current', node: 'i(v1)', analysis: 'transient', kind: 'absolute-peak', from: 0, to: .5, min: 0, max: 3, unit: 'A' },
    ],
    probe: "out",
    judge: null,
    available: true,
  },
  {
    id: 6,
    slug: "mosfet-gate-drive",
    title: "Gate capacitance charging",
    difficulty: "Advanced",
    domain: "Semiconductors",
    summary: "Relate gate-drive resistance and a lumped capacitance to a switching edge.",
    objective: "For the supplied 0–10 V pulse, size RG for a 20–80 ns 10–90% charging time with no more than 1 A peak current. Compare the waveform with the first-order RC estimate.",
    analysis: "Transient",
    acceptance: null,
    attempts: 0,
    xp: 300,
    topics: ["Gate capacitance", "Time constant", "Driver current"],
    constraints: ["20 ns ≤ 10–90% rise time ≤ 80 ns", "Peak drive current ≤ 1 A", "CGS = 2 nF; this lumped RC model excludes Miller charge and parasitic inductance"],
    starterNetlist: `VG drv 0 PULSE(0 10 0 2n 2n 1u 2u)\nRG drv gate 10\nCGS gate 0 2n\n.tran 1n 300n\n.end`,
    probe: "gate",
    designChecks: [
      { id: 'rise', label: 'Gate charging time from 1 V to 9 V', node: 'gate', analysis: 'transient', kind: 'rise-time', levels: [1, 9], from: 0, to: 300e-9, min: 20, max: 80, scale: 1e9, unit: 'ns' },
      { id: 'current', label: 'Peak gate drive current', node: 'i(v1)', analysis: 'transient', kind: 'absolute-peak', from: 0, to: 300e-9, min: 0, max: 1, unit: 'A' },
    ],
    judge: null,
    available: true,
  },
  {
    id: 7,
    slug: "sallen-key-q",
    title: "Sallen–Key without surprise Q",
    difficulty: "Advanced",
    domain: "Op-amps",
    summary: "Measure the natural frequency and damping of a unity-gain active filter.",
    objective: "Measure the nominal cutoff and Q of the supplied Sallen–Key filter. Target a Butterworth response near 5 kHz, then inspect the effect of changing each component within its tolerance.",
    analysis: "AC sweep",
    acceptance: null,
    attempts: 0,
    xp: 340,
    topics: ["Poles", "Quality factor", "Sensitivity"],
    constraints: ["Nominal fc error ≤ 3%; nominal Q ≈ 0.707", "Nominal passband peaking ≤ 0.2 dB", "Explore ±1% resistors and ±5% capacitors; corner drift can exceed 3%"],
    starterNetlist: `V1 in 0 AC 1\nR1 in n1 2.2k\nR2 n1 n2 2.2k\nC1 n1 out 20n\nC2 n2 0 10n\nE1 out 0 n2 out 1meg\n.ac dec 40 100 100k\n.end`,
    probe: "out",
    designChecks: [
      { id: 'cutoff', label: 'Nominal −3 dB cutoff', node: 'out', analysis: 'ac', kind: 'ac-cutoff', min: 4850, max: 5150, unit: 'Hz' },
      { id: 'quality', label: 'Quality factor at the natural frequency', node: 'out', analysis: 'ac', kind: 'ac-quality-factor', min: Math.SQRT1_2 - .006, max: Math.SQRT1_2 + .006, unit: '' },
      { id: 'peaking', label: 'Nominal passband peaking', node: 'out', analysis: 'ac', kind: 'ac-peaking', min: 0, max: .2, unit: 'dB' },
    ],
    judge: null,
    available: true,
  },
  {
    id: 8,
    slug: "cmos-inverter-trip-point",
    title: "CMOS inverter trip point",
    difficulty: "Advanced",
    domain: "Digital",
    summary: "Size complementary devices and inspect the transfer curve of a 1.8 V inverter.",
    objective: "Center the nominal switching point VM near 0.9 V and derive noise margins from the transfer-curve points whose slope is −1. Use the supplied CMOS90 model for the SPICE check.",
    analysis: "DC sweep",
    acceptance: null,
    attempts: 0,
    xp: 360,
    topics: ["CMOS", "Noise margin", "Device sizing"],
    constraints: ["VDD = 1.8 V; |VM − VDD/2| ≤ 100 mV", "Nominal NMH, NML ≥ 0.5 V", "Total W ≤ 50 µm; educational model, no process corners supplied"],
    starterNetlist: `VDD vdd 0 DC 1.8\nVIN in 0 DC 0\nMP out in vdd vdd P90 W=2u L=90n\nMN out in 0 0 N90 W=1u L=90n\n.include modelcard.CMOS90\n.dc VIN 0 1.8 0.01\n.end`,
    probe: "out",
    designChecks: [
      { id: 'trip', label: 'Input at Vin = Vout', node: 'out', analysis: 'dc-sweep', kind: 'trip-point', from: 0, to: 1.8, min: .8, max: 1, unit: 'V' },
      { id: 'noise-low', label: 'Low noise margin (NML)', node: 'out', analysis: 'dc-sweep', kind: 'noise-margin-low', from: 0, to: 1.8, min: .5, max: 1.8, unit: 'V' },
      { id: 'noise-high', label: 'High noise margin (NMH)', node: 'out', analysis: 'dc-sweep', kind: 'noise-margin-high', from: 0, to: 1.8, min: .5, max: 1.8, unit: 'V' },
    ],
    judge: null,
    available: true,
  },
  {
    id: 9,
    slug: "transimpedance-stability",
    title: "Feedback capacitance in a TIA",
    difficulty: "Expert",
    domain: "Op-amps",
    summary: "Measure how a parallel feedback capacitor limits transimpedance bandwidth.",
    objective: "Use the 1 µA AC stimulus to measure transimpedance: divide output voltage by input current. Verify the 100 kΩ low-frequency gain and approximately 796 kHz feedback pole with CF = 2 pF.",
    analysis: "AC sweep",
    acceptance: null,
    attempts: 0,
    xp: 480,
    topics: ["Transimpedance", "Feedback pole", "Sensor capacitance"],
    constraints: ["Low-frequency transimpedance = 100 kΩ ± 1%", "RF = 100 kΩ, CF = 2 pF, CD = 50 pF", "Constant-gain amplifier model; phase margin and noise require a different amplifier model"],
    starterNetlist: `IIN nsum 0 AC 1u\nRF out nsum 100k\nCF out nsum 2p\nCD nsum 0 50p\nEOP out 0 0 nsum 100000\n.ac dec 50 10 10meg\n.end`,
    probe: "out",
    designChecks: [
      { id: 'gain', label: 'Low-frequency transimpedance at 10 Hz', node: 'out', analysis: 'ac', kind: 'sample', at: 10, min: 99000, max: 101000, scale: 1e6, unit: 'Ω' },
      { id: 'pole', label: 'Transimpedance at the 796 kHz pole target', node: 'out', analysis: 'ac', kind: 'sample', at: 1 / (2 * Math.PI * 100000 * 2e-12), min: 100000 * (Math.SQRT1_2 - .01), max: 100000 * (Math.SQRT1_2 + .01), scale: 1e6, unit: 'Ω' },
    ],
    judge: null,
    available: true,
  },
];

challenges.push(...practiceChallenges, ...converterChallenges, ...wiringChallenges, ...expertChallenges, ...dynamicChallenges, ...measurementChallenges);
challenges.forEach((challenge, index) => { challenges[index] = applyCurriculumDefaults(challenge); });

export function getChallenge(slug: string) {
  return challenges.find((challenge) => challenge.slug === slug);
}

export const liveChallenges = challenges.filter((challenge) => challenge.available);
