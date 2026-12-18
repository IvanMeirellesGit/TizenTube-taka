import { configRead } from '../config.js';
import { showModal, buttonItem, overlayPanelItemListRenderer } from './ytUI.js';
import { t } from 'i18next';
import { buildLadder } from '../utils/qualityMath.js';

/**
 * qualityUI.js — resolution picker opened from the player button next to the
 * Speed Controls button (customAction TT_QUALITY_SETTINGS_SHOW).
 *
 * Lists Auto plus the resolutions the current video actually offers, read from
 * the player's getAvailableQualityData() (falling back to the full ladder when
 * the player has nothing yet). Choosing one writes preferredVideoQuality
 * through setClientSettingEndpoint, the same path the settings menu uses, so
 * preferredVideoQuality.js applies the new ceiling immediately and the choice
 * persists.
 */

const FALLBACK_CHOICES = ['2160p', '1440p', '1080p', '720p', '480p', '360p', '240p', '144p'];

export function qualitySettings() {
    let labels = [];
    try {
        const player = document.querySelector('.html5-video-player');
        if (player && typeof player.getAvailableQualityData === 'function') {
            const ladder = buildLadder(player.getAvailableQualityData());
            if (ladder.length) labels = ladder.map((item) => item.qualityLabel);
        }
    } catch (_) { }
    if (!labels.length) labels = FALLBACK_CHOICES;

    const current = configRead('preferredVideoQuality') || 'auto';
    const choices = [{ label: t('settings.options.videoPlayer.options.qualityAuto'), value: 'auto' }];
    for (const label of labels) choices.push({ label, value: label });

    let selectedIndex = 0;
    const buttons = choices.map((choice, idx) => {
        if (choice.value === current) selectedIndex = idx;
        return buttonItem(
            { title: choice.label },
            null,
            [
                {
                    signalAction: {
                        signal: 'POPUP_BACK'
                    }
                },
                {
                    setClientSettingEndpoint: {
                        settingDatas: [
                            {
                                clientSettingEnum: {
                                    item: 'preferredVideoQuality'
                                },
                                stringValue: choice.value
                            }
                        ]
                    }
                }
            ]
        );
    });

    showModal(t('player.quality.title'), overlayPanelItemListRenderer(buttons, selectedIndex), 'tt-quality');
}
