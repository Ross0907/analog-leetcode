import assert from "node:assert/strict";
import test from "node:test";
import { createCircuitPreset } from "../lib/circuit-presets";
import type { CircuitDocument, ConnectionPoint } from "../lib/circuit-document";
import { gradeRequestSchema, gradeResultSchema, gradeSolution, type GradeRequest } from "../lib/grader.server";
import { solutionRankingMetrics } from "../lib/solution-ranking";
import {
  analysisForChallenge,
  compileEditorCircuitDocument,
  createStarterSchematic,
} from "../app/components/textbook-schematic-editor";

const judgedSlugs = [
  "precision-voltage-divider",
  "rc-cutoff-1khz",
  "inverting-gain-stage",
] as const;

function request(problemSlug: typeof judgedSlugs[number], circuitDocument: CircuitDocument): GradeRequest {
  return gradeRequestSchema.parse({
    problemSlug,
    problemVersion: 1,
    idempotencyKey: crypto.randomUUID(),
    circuitDocument,
  });
}

const pin = (componentId: string, pinId: string): ConnectionPoint => ({ type: "pin", componentId, pinId });

test("all three visual fixed-topology starter diagrams pass server verification", () => {
  for (const problemSlug of judgedSlugs) {
    const circuitDocument = compileEditorCircuitDocument(
      createStarterSchematic(problemSlug),
      analysisForChallenge(problemSlug),
    );
    const result = gradeSolution(request(problemSlug, circuitDocument));
    assert.equal(result.passed, true, `${problemSlug}: ${result.diagnostics[0]?.value}`);
    assert.match(result.summary, /Fixed-topology design check passed/i);
    assert.match(result.graderVersion, /fixed-topology-v2\.0\.0$/);
    assert.deepEqual(Object.keys(result.ranking ?? {}).sort(), solutionRankingMetrics(problemSlug).map(({ id }) => id).sort());
    assert.equal(gradeResultSchema.safeParse(result).success, true);
  }
});

test("accepted circuits are compared by verified power, error headroom, impedance, and design part count", () => {
  const divider = createCircuitPreset("precision-voltage-divider");
  const baseline = gradeSolution(request("precision-voltage-divider", divider));
  assert.deepEqual(baseline.ranking, { components: 2, margin: 0.4, power: Number((5.5 ** 2 / (20 * 0.999)).toFixed(6)) });

  const lowerPower: CircuitDocument = {
    ...divider,
    components: divider.components.map((component) => component.kind === "resistor"
      ? { ...component, parameters: { ...component.parameters, resistanceOhm: 20_000 } }
      : component),
  };
  const improved = gradeSolution(request("precision-voltage-divider", lowerPower));
  assert.equal(improved.passed, true);
  assert.equal(improved.ranking?.components, 2);
  assert.equal(improved.ranking?.margin, baseline.ranking?.margin);
  assert.ok(Math.abs(improved.ranking!.power! * 2 - baseline.ranking!.power!) < 2e-6);

  const rc = createCircuitPreset("rc-cutoff-1khz");
  const higherImpedance: CircuitDocument = {
    ...rc,
    components: rc.components.map((component) => component.kind === "resistor"
      ? { ...component, parameters: { ...component.parameters, resistanceOhm: component.parameters.resistanceOhm * 2 } }
      : component.kind === "capacitor"
        ? { ...component, parameters: { ...component.parameters, capacitanceF: component.parameters.capacitanceF / 2 } }
        : component),
  };
  const originalFilter = gradeSolution(request("rc-cutoff-1khz", rc));
  const improvedFilter = gradeSolution(request("rc-cutoff-1khz", higherImpedance));
  assert.equal(improvedFilter.passed, true);
  assert.equal(improvedFilter.ranking?.margin, originalFilter.ranking?.margin);
  assert.ok(Math.abs(improvedFilter.ranking!.impedance! - originalFilter.ranking!.impedance! * 2) < 2e-6);

  const amplifier = gradeSolution(request("inverting-gain-stage", createCircuitPreset("inverting-gain-stage")));
  assert.equal(amplifier.passed, true);
  assert.equal(amplifier.ranking?.components, 3);
  assert.equal(amplifier.ranking?.impedance, 9.99);
  assert.equal(gradeResultSchema.safeParse({ ...amplifier, ranking: undefined }).success, true, "stored older grades remain readable");
});

test("a disconnected divider schematic is rejected before value grading", () => {
  const source = createCircuitPreset("precision-voltage-divider");
  const disconnected: CircuitDocument = {
    ...source,
    wires: source.wires.filter((wire) => wire.id !== "w2"),
  };
  const result = gradeSolution(request("precision-voltage-divider", disconnected));
  assert.equal(result.passed, false);
  assert.equal(result.score, 0);
  assert.match(result.summary, /rejected the schematic/i);
  assert.match(result.diagnostics[0]?.value ?? "", /not connected/i);
});

test("a connected but wrong RC topology is rejected", () => {
  const source = createCircuitPreset("rc-cutoff-1khz");
  const wrongTopology: CircuitDocument = {
    ...source,
    wires: [
      ...source.wires.filter((wire) => wire.id !== "w2"),
      { id: "w5", from: pin("r1", "b"), to: pin("gnd", "gnd"), waypoints: [] },
      { id: "w6", from: pin("v1", "positive"), to: pin("c1", "a"), waypoints: [] },
    ],
  };
  const result = gradeSolution(request("rc-cutoff-1khz", wrongTopology));
  assert.equal(result.passed, false);
  assert.equal(result.score, 0);
  assert.match(result.diagnostics[0]?.value ?? "", /fixed V1/i);
});

test("tampering with fixed stimulus or adding a component is rejected", () => {
  const source = createCircuitPreset("precision-voltage-divider");
  const tamperedSource: CircuitDocument = {
    ...source,
    components: source.components.map((component) => component.reference === "V1" && component.kind === "voltage-source"
      ? { ...component, parameters: { ...component.parameters, dcV: 12 } }
      : component),
  };
  assert.equal(gradeSolution(request("precision-voltage-divider", tamperedSource)).passed, false);

  const extraComponent: CircuitDocument = {
    ...source,
    components: [
      ...source.components,
      {
        id: "r3",
        reference: "R3",
        position: { x: 200, y: 200 },
        rotation: 0,
        kind: "resistor",
        parameters: { resistanceOhm: 10_000 },
      },
    ],
    wires: [
      ...source.wires,
      { id: "w5", from: pin("r3", "a"), to: pin("v1", "positive"), waypoints: [] },
      { id: "w6", from: pin("r3", "b"), to: pin("gnd", "gnd"), waypoints: [] },
    ],
  };
  const extraResult = gradeSolution(request("precision-voltage-divider", extraComponent));
  assert.equal(extraResult.passed, false);
  assert.equal(extraResult.ranking, undefined);
  assert.match(extraResult.diagnostics[0]?.value ?? "", /exactly 4 electrical components/i);
});

test("correct numbers in raw solver text cannot influence acceptance", () => {
  const source = createCircuitPreset("precision-voltage-divider");
  const wrongValues: CircuitDocument = {
    ...source,
    components: source.components.map((component) => {
      if (component.reference === "R1" && component.kind === "resistor") {
        return { ...component, parameters: { ...component.parameters, resistanceOhm: 1_000 } };
      }
      if (component.reference === "R2" && component.kind === "resistor") {
        return { ...component, parameters: { ...component.parameters, resistanceOhm: 2_000 } };
      }
      return component;
    }),
  };

  const result = gradeSolution(request("precision-voltage-divider", wrongValues));
  assert.equal(result.passed, false);
  assert.equal(result.ranking, undefined);

  const withRawDeck = gradeRequestSchema.safeParse({
    problemSlug: "precision-voltage-divider",
    problemVersion: 1,
    idempotencyKey: crypto.randomUUID(),
    circuitDocument: wrongValues,
    netlist: "V1 vin 0 5\nR1 vin out 10k\nR2 out 0 10k\n.op\n.end",
  });
  assert.equal(withRawDeck.success, false, "the strict request must reject raw solver text");

  const legacyClientValues = gradeRequestSchema.safeParse({
    problemSlug: "precision-voltage-divider",
    problemVersion: 1,
    idempotencyKey: crypto.randomUUID(),
    solution: { r1: 10_000, r2: 10_000 },
  });
  assert.equal(legacyClientValues.success, false, "client-extracted values are no longer a grading input");

  const forgedRanking = gradeRequestSchema.safeParse({ ...request("precision-voltage-divider", source), ranking: { power: 0 } });
  assert.equal(forgedRanking.success, false, "client-supplied metrics never enter the comparison");
});
