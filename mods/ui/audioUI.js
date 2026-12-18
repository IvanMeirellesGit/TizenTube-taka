import { configRead } from '../config.js';
import { t } from 'i18next';
import { getAudioStatus } from '../features/audioEnhance.js';

/**
 * audioUI.js — shared menu definition for the Audio settings: used by the
 * settings tree (Settings > Áudio) and by the player's playback-settings
 * popup button (customAction SHOW_AUDIO_PANEL). Plain option arrays on
 * purpose, so the same structure works inside the settings modal and a modal
 * opened directly from the remote.
 */

function currentValueSubtitle(getValue) {
    return () => t('settings.currentValue', { value: getValue() });
}

export function audioVolumeLabel(value) {
    const percent = Math.round((Number(value) || 0) * 100);
    return percent > 0
        ? t('settings.options.audio.volumeBoost.value', { percent })
        : t('settings.options.audio.volumeBoost.off');
}

export function audioPresetLabel(value) {
    return t('settings.options.audio.eqPreset.options.' + (value || 'off'));
}

export function audioBassLabel(value) {
    const db = Number(value) || 0;
    return db ? t('settings.options.audio.bassBoost.value', { db }) : t('settings.options.audio.bassBoost.off');
}

export function audioVoiceLabel(value) {
    const db = Number(value) || 0;
    return db ? t('settings.options.audio.voiceClarity.value', { db }) : t('settings.options.audio.voiceClarity.off');
}

export function audioStatusLabel() {
    const st = getAudioStatus();
    if (!st.active) return t('settings.options.audio.status.off');
    if (st.failed) return t('settings.options.audio.status.failed');
    if (st.hasContext) return t('settings.options.audio.status.active', { state: st.state || '?' });
    return t('settings.options.audio.status.starting');
}

export function audioMenuOptions() {
    return [
        {
            name: t('settings.options.audio.status.title'),
            subtitle: () => audioStatusLabel(),
            icon: 'BUG_REPORT',
            customAction: { action: 'AUDIO_STATUS_SHOW' }
        },
        {
            name: t('settings.options.audio.volumeBoost.title'),
            subtitle: currentValueSubtitle(() => audioVolumeLabel(configRead('audioVolumeBoost'))),
            icon: 'PLAY_CIRCLE',
            value: null,
            menuId: 'tt-audio-volume-boost',
            menuHeader: {
                title: t('settings.options.audio.volumeBoost.title'),
                subtitle: t('settings.options.audio.volumeBoost.subtitle')
            },
            options: [0, 0.5, 1, 1.5, 2].map((value) => ({
                name: value === 0
                    ? t('settings.options.audio.volumeBoost.off')
                    : t('settings.options.audio.volumeBoost.value', { percent: Math.round(value * 100) }),
                key: 'audioVolumeBoost',
                value
            }))
        },
        {
            name: t('settings.options.audio.eqPreset.title'),
            subtitle: currentValueSubtitle(() => audioPresetLabel(configRead('audioEqPreset'))),
            icon: 'YOUTUBE_MUSIC',
            value: null,
            menuId: 'tt-audio-eq-preset',
            menuHeader: {
                title: t('settings.options.audio.eqPreset.title'),
                subtitle: t('settings.options.audio.eqPreset.subtitle')
            },
            options: ['off', 'music', 'movie', 'voice', 'night'].map((preset) => ({
                name: t('settings.options.audio.eqPreset.options.' + preset),
                key: 'audioEqPreset',
                value: preset
            }))
        },
        {
            name: t('settings.options.audio.bassBoost.title'),
            subtitle: currentValueSubtitle(() => audioBassLabel(configRead('audioBassBoostDb'))),
            icon: 'PLAY_CIRCLE',
            value: null,
            menuId: 'tt-audio-bass-boost',
            menuHeader: {
                title: t('settings.options.audio.bassBoost.title'),
                subtitle: t('settings.options.audio.bassBoost.subtitle')
            },
            options: [0, 2, 4, 6].map((db) => ({
                name: db === 0
                    ? t('settings.options.audio.bassBoost.off')
                    : t('settings.options.audio.bassBoost.value', { db }),
                key: 'audioBassBoostDb',
                value: db
            }))
        },
        {
            name: t('settings.options.audio.voiceClarity.title'),
            subtitle: currentValueSubtitle(() => audioVoiceLabel(configRead('audioVoiceClarityDb'))),
            icon: 'PLAY_CIRCLE',
            value: null,
            menuId: 'tt-audio-voice-clarity',
            menuHeader: {
                title: t('settings.options.audio.voiceClarity.title'),
                subtitle: t('settings.options.audio.voiceClarity.subtitle')
            },
            options: [0, 2, 4, 6].map((db) => ({
                name: db === 0
                    ? t('settings.options.audio.voiceClarity.off')
                    : t('settings.options.audio.voiceClarity.value', { db }),
                key: 'audioVoiceClarityDb',
                value: db
            }))
        }
    ];
}
