import { t } from '../i18n/i18n.js';
import { StorageService } from '../stats/StorageService.js';

// The visit counter (js/usage.js) never sends from a browser with this mark.
// ?me=1 sets it too. A plain '1', not JSON, so it can't go through StorageService.
export const USAGE_OPT_OUT_KEY = 'usage.me';

/**
 * SettingsUI - Settings panel: each AI player's difficulty, and whether this
 * device's visits are counted.
 */
export class SettingsUI {
    constructor() {
        this.modal = null;
        this.overlay = null;
        this.isInitialized = false;
        this.onDifficultyChange = null;
    }

    /**
     * Initialize the settings UI elements
     */
    init() {
        if (this.isInitialized) return;

        this.modal = document.getElementById('settings-modal');
        this.overlay = document.getElementById('settings-overlay');
        this.closeSettingsBtn = document.getElementById('close-settings-btn');
        this.settingsBtn = document.getElementById('settings-btn');

        if (!this.modal) {
            console.warn('SettingsUI: Settings modal not found in DOM');
            return;
        }

        this._bindEvents();
        this._initDifficulty();
        this._initUsageOptOut();
        this.isInitialized = true;
    }

    /**
     * "Don't count my visits on this device": the way to leave out a browser
     * where ?me=1 can't be typed, such as an iPhone Home Screen app (its own
     * storage, no address bar). Takes effect from the next page load.
     * @private
     */
    _initUsageOptOut() {
        this.usageOptOut = document.getElementById('usage-optout');
        if (!this.usageOptOut) return;
        this._refreshUsageOptOut();
        this.usageOptOut.addEventListener('change', () => {
            try {
                if (this.usageOptOut.checked) localStorage.setItem(USAGE_OPT_OUT_KEY, '1');
                else localStorage.removeItem(USAGE_OPT_OUT_KEY);
            } catch (e) {
                this._refreshUsageOptOut();
            }
        });
    }

    /** Show this device's mark (?me=1 may have set it since). @private */
    _refreshUsageOptOut() {
        if (!this.usageOptOut) return;
        try {
            this.usageOptOut.checked = localStorage.getItem(USAGE_OPT_OUT_KEY) === '1';
        } catch (e) {
            // No storage: the counter can't send from here either.
            this.usageOptOut.checked = true;
            this.usageOptOut.disabled = true;
        }
    }

    /**
     * Initialize difficulty buttons from localStorage and bind click handlers.
     * @private
     */
    _initDifficulty() {
        const saved = StorageService.get('7fichas_difficulty') || { opp1: 'master', partner: 'master', opp2: 'master' };
        const playerMap = { 1: saved.opp1, 2: saved.partner, 3: saved.opp2 };

        document.querySelectorAll('.diff-btn').forEach(btn => {
            const playerIndex = parseInt(btn.dataset.player, 10);
            const level = btn.dataset.level;

            // Apply saved active state
            btn.classList.toggle('active', level === playerMap[playerIndex]);

            btn.addEventListener('click', () => {
                // Update active class within same player group
                document.querySelectorAll(`.diff-btn[data-player="${playerIndex}"]`)
                    .forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                // Persist to localStorage
                const current = StorageService.get('7fichas_difficulty') || { opp1: 'master', partner: 'master', opp2: 'master' };
                if (playerIndex === 1) current.opp1 = level;
                else if (playerIndex === 2) current.partner = level;
                else if (playerIndex === 3) current.opp2 = level;
                StorageService.set('7fichas_difficulty', current);

                // Update on-board badge
                this._updateDiffBadge(playerIndex, level);

                // Notify main controller
                if (this.onDifficultyChange) this.onDifficultyChange(playerIndex, level);
            });
        });

        // Render initial badges
        this.refreshBadges();
    }

    /**
     * Update the on-board difficulty badge for one player.
     * @private
     */
    _updateDiffBadge(playerIndex, level) {
        const badge = document.getElementById(`diff-badge-${playerIndex}`);
        if (!badge) return;
        badge.textContent = t(`settings.difficulty.${level}`);
        badge.className = `diff-badge diff-badge-${level}`;
    }

    /**
     * Re-render all difficulty badges from localStorage (call after language change).
     */
    refreshBadges() {
        const saved = StorageService.get('7fichas_difficulty') || { opp1: 'master', partner: 'master', opp2: 'master' };
        this._updateDiffBadge(1, saved.opp1);
        this._updateDiffBadge(2, saved.partner || 'master');
        this._updateDiffBadge(3, saved.opp2);
    }

    /**
     * Bind event handlers
     * @private
     */
    _bindEvents() {
        if (this.settingsBtn) {
            this.settingsBtn.addEventListener('click', () => this.show());
        }

        if (this.closeSettingsBtn) {
            this.closeSettingsBtn.addEventListener('click', () => this.hide());
        }

        if (this.overlay) {
            this.overlay.addEventListener('click', () => this.hide());
        }
    }

    /**
     * Show the settings modal
     */
    show() {
        if (!this.isInitialized) this.init();
        this._refreshUsageOptOut();

        if (this.modal) {
            this.modal.classList.add('visible');
        }
        if (this.overlay) {
            this.overlay.classList.add('visible');
        }
    }

    /**
     * Hide the settings modal
     */
    hide() {
        if (this.modal) {
            this.modal.classList.remove('visible');
        }
        if (this.overlay) {
            this.overlay.classList.remove('visible');
        }
    }
}
