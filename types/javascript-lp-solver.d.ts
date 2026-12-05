declare module 'javascript-lp-solver' {
  const solver: { Solve(model: unknown, precision?: number, full?: boolean, options?: unknown): Record<string, unknown> };
  export default solver;
}
