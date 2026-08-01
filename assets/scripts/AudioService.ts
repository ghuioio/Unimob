import { _decorator, AudioClip, AudioSource, Component } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('AudioService')
export class AudioService extends Component {
    @property(AudioSource)
    source: AudioSource | null = null;

    @property(AudioClip)
    clickClip: AudioClip | null = null;

    @property(AudioClip)
    coinClip: AudioClip | null = null;

    @property(AudioClip)
    finishOrderClip: AudioClip | null = null;

    @property(AudioClip)
    gunClip: AudioClip | null = null;

    @property(AudioClip)
    bgmClip: AudioClip | null = null;

    private bgmStarted = false;

    playClick(): void {
        this.playOneShot(this.clickClip, 0.7);
    }

    playCoin(): void {
        this.playOneShot(this.coinClip, 0.7);
    }

    playFinishOrder(): void {
        this.playOneShot(this.finishOrderClip, 0.7);
    }

    playGun(): void {
        this.playOneShot(this.gunClip, 0.5);
    }

    startBgmAfterInteraction(): void {
        if (this.bgmStarted || !this.source || !this.bgmClip) return;
        this.bgmStarted = true;
        this.source.clip = this.bgmClip;
        this.source.loop = true;
        this.source.volume = 0.45;
        this.source.play();
    }

    private playOneShot(clip: AudioClip | null, volume: number): void {
        if (!this.source || !clip) return;
        this.source.playOneShot(clip, volume);
    }
}
