/**
 * Small playable-ad bridge with safe browser fallbacks.
 *
 * Replace these defaults with the final game's product pages before publishing.
 * Network-provided URLs always take precedence.
 */
export class PlayableSDK {
    static androidUrl = 'https://play.google.com/store/apps';
    static iosUrl = 'https://apps.apple.com/';

    private static readySent = false;
    private static endSent = false;

    static gameReady(): void {
        if (this.readySent) return;
        this.readySent = true;

        const w = window as any;
        try {
            if (w.super_html) {
                w.super_html.google_play_url = w.super_html.google_play_url || this.androidUrl;
                w.super_html.appstore_url = w.super_html.appstore_url || this.iosUrl;
                w.super_html.game_ready?.();
            }
        } catch (error) {
            console.warn('[PlayableSDK] game_ready failed', error);
        }
    }

    static openStore(): void {
        const w = window as any;
        const ios = /iPad|iPhone|iPod/i.test(navigator.userAgent);
        const fallbackUrl = ios ? this.iosUrl : this.androidUrl;
        const networkUrl = ios
            ? w.super_html?.appstore_url
            : w.super_html?.google_play_url;
        const url = networkUrl || fallbackUrl;

        if (!this.endSent) {
            this.endSent = true;
            try {
                w.super_html?.game_end?.();
            } catch (error) {
                console.warn('[PlayableSDK] game_end failed', error);
            }
        }

        try {
            if (w.super_html_channel === 'facebook' && w.FbPlayableAd?.onCTAClick) {
                w.FbPlayableAd.onCTAClick();
                return;
            }
            if (w.super_html_channel === 'google' && w.ExitApi?.exit) {
                w.ExitApi.exit();
                return;
            }
            if (w.super_html?.download) {
                w.super_html.download(url);
                return;
            }
            if (w.mraid?.open) {
                w.mraid.open(url);
                return;
            }
        } catch (error) {
            console.warn('[PlayableSDK] network open failed', error);
        }

        window.open(url, '_blank');
    }
}
