export const QUESTION_DIFFICULTIES = ['Foundation', 'Intermediate', 'Advanced'] as const;
export const MAX_QUESTION_EXAMPLES = 5;

export function readQuestionDraft(values: FormData) {
  const read = (name: string) => String(values.get(name) ?? '').trim();
  const exampleIds = values.getAll('exampleId');
  const outputs = values.getAll('exampleOutput');
  const explanations = values.getAll('exampleExplanation');
  return {
    title: read('title'),
    difficulty: read('difficulty'),
    statement: read('statement'),
    constraints: read('constraints'),
    examples: values.getAll('exampleInput').map((input, index) => ({
      id: String(exampleIds[index]),
      input: String(input).trim(),
      output: String(outputs[index] ?? '').trim(),
      explanation: String(explanations[index] ?? '').trim(),
    })),
    verification: read('verification'),
  };
}

export type QuestionDraft = ReturnType<typeof readQuestionDraft>;

export function formatQuestionBody(draft: QuestionDraft) {
  return [
    `Difficulty: ${draft.difficulty}`,
    `## Problem statement\n\n${draft.statement}`,
    `## Constraints\n\n${draft.constraints}`,
    ...draft.examples.map((example, index) => [
      `## Example ${index + 1}`,
      `Input or setup\n${example.input}`,
      `Expected result\n${example.output}`,
      example.explanation ? `Explanation\n${example.explanation}` : '',
    ].filter(Boolean).join('\n\n')),
    `## Verification\n\n${draft.verification}`,
  ].join('\n\n');
}
