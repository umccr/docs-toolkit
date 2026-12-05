/**
 * Problems the Markdown steps find while Astro renders the pages. `umccr-docs check` and `build` collect them all, so
 * one run reports every problem in every page; without a collector, as in a plain `astro build`, the first page with a
 * problem stops the build.
 *
 * Astro loads its configuration, and the steps with it, as modules of its own, so the collector is kept on globalThis
 * under a registered symbol, where both copies of this module find it.
 */
const COLLECTOR = Symbol.for('umccr-docs.problems');

type Collector = (problem: string) => void;

function collector(): Collector | undefined {
  return (globalThis as Record<symbol, Collector | undefined>)[COLLECTOR];
}

/** Reports a page's problems: to the collector when there is one, and otherwise as an error that stops the build. */
export function reportProblems(heading: string, problems: readonly string[]): void {
  if (problems.length === 0) return;
  const collect = collector();
  if (collect) {
    for (const problem of problems) collect(problem);
    return;
  }
  throw new Error([heading, ...problems.map((problem) => `  - ${problem}`)].join('\n'));
}

/** From now on, hands each problem reported to `print` rather than stopping the work, as a preview server needs. */
export function printProblems(print: (problem: string) => void): void {
  (globalThis as Record<symbol, Collector | undefined>)[COLLECTOR] = print;
}

/** Runs `work` with every problem reported meanwhile collected, rather than stopping it. */
export async function collectingProblems<T>(work: () => Promise<T>): Promise<{ result: T; problems: string[] }> {
  const problems: string[] = [];
  const global = globalThis as Record<symbol, Collector | undefined>;
  const previous = global[COLLECTOR];
  global[COLLECTOR] = (problem) => {
    if (!problems.includes(problem)) problems.push(problem);
  };
  try {
    return { result: await work(), problems };
  } finally {
    global[COLLECTOR] = previous;
  }
}
