// Start the clock before claim I/O. A suspended process must not start a
// send after another worker has recovered a five-minute-old attempt.
export function claimWindow() {
  const wall = Date.now(), monotonic = performance.now();
  return () => {
    const age = Date.now() - wall;
    return age >= 0 && age < 90_000 && performance.now() - monotonic < 90_000;
  };
}
