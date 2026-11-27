// A test helper: how much longer a run takes when its input grows by
// `STEP`, for the tests that hold a parser linear. A time against a fixed
// limit fails on a busy machine; a ratio of two times moves far less, as
// a linear run's is about `STEP` and a quadratic one's about its square.
//
// Each run is timed by its thread's CPU time, which leaves out the time it
// waits for a core. The two sizes run in rounds, each round's two runs
// side by side and so under the same load, and the median of the rounds'
// ratios counts. Measured alone, beside two other runs of the suite, and
// in a `nix flake check` build beside those, the linear parsers' ratios
// stayed between 3.5 and 4.9, and deliberately quadratic ones' above 8.

/** How many times larger the second input is than the first. */
export const STEP = 4;

/** The growth a linear run's ratio lies between: above it, more than linear; below it, too little growth to have been measured. */
export const LINEAR_GROWTH = { least: STEP / 2, most: 2 * STEP } as const;

/**
 * The least CPU time, in milliseconds, the smaller input's runs may take:
 * on Linux a thread's CPU time may advance only by scheduler ticks of up
 * to 4 ms, so a shorter run's time is mostly the tick's.
 */
export const FLOOR_MS = 20;

/** The CPU time this thread has spent, in milliseconds. */
const cpuTime = (): number => {
  const { user, system } = process.threadCpuUsage();

  return (user + system) / 1000;
};

/** How long `repeats` runs of `run` keep this thread busy, in milliseconds. */
const timed = (run: () => unknown, repeats: number): number => {
  const started = cpuTime();
  Array.from({ length: repeats }).forEach(() => run());

  return cpuTime() - started;
};

/** The middle value, or the mean of the middle two; NaN for none. */
export const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 1
    ? (sorted[middle] ?? Number.NaN)
    : ((sorted[middle - 1] ?? Number.NaN) + (sorted[middle] ?? Number.NaN)) / 2;
};

export type Measure = Readonly<{
  /** How many times one timing runs the parser on its input. */
  repeats?: number;
  /** How many rounds of the two sizes to time. */
  rounds?: number;
}>;

/**
 * How many times longer `run` takes on the input `sized` makes of
 * `STEP * n` than on the one of `n`: the median of the rounds' ratios.
 * Refuses a measure whose smaller input runs under `FLOOR_MS`.
 */
export const growth = <T>(
  run: (input: T) => unknown,
  sized: (n: number) => T,
  n: number,
  { repeats = 1, rounds = 7 }: Measure = {},
): number => {
  if (rounds < 1 || repeats < 1) {
    throw new RangeError(`a growth needs a round and a run, not ${rounds} rounds of ${repeats} runs`);
  }
  const single = sized(n);
  const grown = sized(STEP * n);
  const times = Array.from({ length: rounds }, () => ({
    single: timed(() => run(single), repeats),
    grown: timed(() => run(grown), repeats),
  }));
  const least = Math.min(...times.map((time) => time.single));
  if (least < FLOOR_MS) {
    throw new RangeError(
      `the smaller input ran in ${least.toFixed(1)} ms, under the ${FLOOR_MS} ms a CPU clock that advances by ticks needs; give it more repeats or a larger input`,
    );
  }

  return median(times.map((time) => time.grown / time.single));
};
