export const MAX_ACQUISITION_SAMPLES = 262_144;

// The time axis and every probe share a 16 MiB sample budget.
export const MAX_ACQUISITION_VALUES = 2_097_152;

export function acquisitionSampleCapacity(channels: number) {
  return Math.min(MAX_ACQUISITION_SAMPLES, Math.floor(MAX_ACQUISITION_VALUES / (Math.max(1, channels) + 1)));
}
