const QUIET_RMS = 0.0007;

export function trimSpeechPadding(samples, sampleRate) {
  const window = Math.max(1, Math.round(sampleRate * 0.01));
  let first = 0;
  let last = samples.length;

  function quiet(start, end) {
    let energy = 0;
    for (let index = start; index < end; index++) energy += samples[index] ** 2;
    return energy <= (end - start) * QUIET_RMS ** 2;
  }

  while (first + window <= last && quiet(first, first + window)) first += window;
  if (first + window > last) return samples;
  while (last - window > first && quiet(last - window, last)) last -= window;

  const start = Math.max(0, first - Math.round(sampleRate * 0.05));
  const end = Math.min(samples.length, last + Math.round(sampleRate * 0.17));
  return samples.subarray(start, end);
}
