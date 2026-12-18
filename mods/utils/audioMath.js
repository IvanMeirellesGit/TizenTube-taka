// Pure audio preset math for audioEnhance.js (unit-testable in Node).

export const AUDIO_PRESETS = {
  off:   { bassDb: 0, voiceDb: 0, trebleDb: 0, highpassHz: 0,  compressor: false },
  music: { bassDb: 4, voiceDb: 0, trebleDb: 2, highpassHz: 0,  compressor: false },
  movie: { bassDb: 2, voiceDb: 3, trebleDb: 0, highpassHz: 0,  compressor: false },
  voice: { bassDb: 0, voiceDb: 4, trebleDb: 0, highpassHz: 90, compressor: false },
  night: { bassDb: 0, voiceDb: 2, trebleDb: 0, highpassHz: 80, compressor: true },
};

export function audioPresetParams(preset) {
  return AUDIO_PRESETS[preset] || AUDIO_PRESETS.off;
}

export function computeAudioParams({ volumeBoost, eqPreset, bassBoostDb, voiceClarityDb } = {}) {
  const preset = audioPresetParams(eqPreset);
  const boost = Math.max(0, Math.min(2, Number(volumeBoost) || 0));
  const extraBass = Math.max(0, Math.min(12, Number(bassBoostDb) || 0));
  const extraVoice = Math.max(0, Math.min(12, Number(voiceClarityDb) || 0));

  const bassGainDb = preset.bassDb + extraBass;
  const voiceGainDb = preset.voiceDb + extraVoice;
  const trebleGainDb = preset.trebleDb;
  const gain = 1 + boost;

  let compressor = null;
  if (preset.compressor && boost > 0) {
    compressor = { threshold: -12, knee: 8, ratio: 8, attack: 0.01, release: 0.3 };
  } else if (preset.compressor) {
    compressor = { threshold: -26, knee: 12, ratio: 5, attack: 0.01, release: 0.4 };
  } else if (boost > 0) {
    compressor = { threshold: -3, knee: 4, ratio: 12, attack: 0.003, release: 0.25 };
  }

  const active = gain !== 1
    || preset !== AUDIO_PRESETS.off
    || bassGainDb !== 0
    || voiceGainDb !== 0
    || trebleGainDb !== 0
    || preset.highpassHz > 0
    || !!compressor;

  return {
    active,
    highpassHz: preset.highpassHz,
    bassGainDb,
    voiceGainDb,
    trebleGainDb,
    gain,
    compressor,
  };
}
