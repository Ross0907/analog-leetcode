import type { Challenge } from "./challenges";

type AssessmentChallenge = Pick<Challenge, "judge" | "solution" | "designChecks">;

export function challengeAssessment({ judge, solution, designChecks }: AssessmentChallenge) {
  if (judge) return {
    label: "Auto-graded",
    heading: "Automated checks available",
    instructions: "Submit your circuit to test its connections, component values, and design requirements. Signed-in passes can appear in the public rankings under an alias.",
  };
  if (solution) return {
    label: "Answer check",
    heading: "Submit a numerical answer",
    instructions: "Enter the requested quantity in the answer box. AnaCode checks it against the expected value and tolerance.",
  };
  if (designChecks?.length) return {
    label: "Circuit checks",
    heading: "Measured circuit targets",
    instructions: "Select Submit circuit to simulate your schematic and compare the measurements with the listed targets.",
  };
  return {
    label: "Simulation only",
    heading: "Simulation exercise",
    instructions: "Compare your simulated measurements with the design objective and constraints. This exercise is self-checked.",
  };
}
