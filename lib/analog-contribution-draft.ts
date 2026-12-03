import { validateCircuitJsText } from './circuitjs';
import { CONTRIBUTION_LIMITS, type ContributionKind } from './contributions';

function circuitDraftKey(kind: ContributionKind, problemSlug: string | undefined) {
  if (kind === 'question' && problemSlug === undefined) return 'anacode:contribution-circuit:question';
  if (kind === 'solution' && problemSlug && /^[a-z0-9-]{1,96}$/.test(problemSlug)) {
    return 'anacode:contribution-circuit:solution:' + problemSlug;
  }
  throw new Error('Choose an analog problem before attaching its schematic.');
}

export function stageAnalogContributionCircuit(kind: ContributionKind, problemSlug: string | undefined, source: string) {
  const key = circuitDraftKey(kind, problemSlug);
  const circuit = source.trim();
  if (circuit.length > CONTRIBUTION_LIMITS.source) {
    throw new Error('The schematic exceeds the 12,000-character attachment limit. Simplify it or submit a walkthrough on its own.');
  }
  validateCircuitJsText(circuit);
  try {
    sessionStorage.setItem(key, circuit);
  } catch {
    throw new Error('The browser could not stage this schematic. Export it and attach the exported file instead.');
  }
}

export function readStagedAnalogContributionCircuit(kind: ContributionKind, problemSlug: string | undefined) {
  try {
    const circuit = sessionStorage.getItem(circuitDraftKey(kind, problemSlug));
    return circuit && circuit.length <= CONTRIBUTION_LIMITS.source ? validateCircuitJsText(circuit) : null;
  } catch {
    return null;
  }
}

export function clearStagedAnalogContributionCircuit(kind: ContributionKind, problemSlug: string | undefined, circuit: string) {
  try {
    const key = circuitDraftKey(kind, problemSlug);
    if (sessionStorage.getItem(key) === circuit) sessionStorage.removeItem(key);
  } catch {
    // A receipt remains valid when browser storage is unavailable.
  }
}
