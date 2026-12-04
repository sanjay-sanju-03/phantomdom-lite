import type { Parameters } from "fast-check";

/** Shared fast-check parameters: fixed seed, at least 100 runs. */
export const FC_SEED = 20261204;
export const FC_NUM_RUNS = 100;

export const fcConfig: Parameters<unknown> = {
  seed: FC_SEED,
  numRuns: FC_NUM_RUNS,
};
