import { _decorator, Component, Node, tween, v3, Vec3 } from 'cc';
import { playAnimation } from './FlowNodeUtil';

const { ccclass, property } = _decorator;

/** Boss health and animation facade. Target selection lives in SoldierSquadController. */
@ccclass('BossHealth')
export class BossHealth extends Component {
    @property({ type: Node, tooltip: 'Boss FBX instance.' })
    boss: Node | null = null;

    @property({ tooltip: 'Boss health; high enough for the five-order playable loop.' })
    maxHealth = 500;

    @property({ tooltip: 'Boss spawn animation used during the intro.' })
    spawnAnimation = 'Boss 1_Spawn';

    @property({ tooltip: 'Boss idle animation.' })
    idleAnimation = 'Boss 1_Idle';

    @property({ tooltip: 'Duration of the one-time spawn animation before switching to idle.' })
    spawnDuration = 0.75;

    @property({ tooltip: 'Boss counterattack animation.' })
    attackAnimation = 'Boss 1_Attack 1';

    @property({ tooltip: 'Boss hit animation.' })
    hitAnimation = 'Boss 1_Bi tan cong';

    @property({ tooltip: 'Boss death animation.' })
    dieAnimation = 'Boss 1_Die';

    private health = 500;
    private originalScale = new Vec3();
    private onHealthChanged: ((fraction: number) => void) | null = null;

    get alive(): boolean {
        return this.health > 0;
    }

    initialize(onHealthChanged: (fraction: number) => void): void {
        this.health = this.maxHealth;
        this.onHealthChanged = onHealthChanged;
        if (this.boss) this.originalScale.set(this.boss.scale);
        onHealthChanged(1);
        playAnimation(this.boss, this.idleAnimation);
    }

    playIntro(): void {
        playAnimation(this.boss, this.spawnAnimation);
        if (!this.boss) return;
        const normal = this.boss.scale.clone();
        this.boss.setScale(v3(normal.x * 0.6, normal.y * 0.6, normal.z * 0.6));
        tween(this.boss).to(0.45, { scale: normal }, { easing: 'backOut' }).start();
        // Spawn is a one-shot; continue with the looping idle rather than replaying it.
        this.scheduleOnce(() => this.alive && playAnimation(this.boss, this.idleAnimation), this.spawnDuration);
    }

    playAttack(): void {
        playAnimation(this.boss, this.attackAnimation);
        if (!this.boss) return;
        const rest = this.boss.position.clone();
        tween(this.boss)
            .by(0.16, { position: v3(0, -18, 0) })
            .to(0.2, { position: rest })
            .call(() => this.alive && playAnimation(this.boss, this.idleAnimation))
            .start();
    }

    takeDamage(amount: number): void {
        if (!this.boss || !this.alive) return;
        this.health = Math.max(0, this.health - Math.max(0, amount));
        this.onHealthChanged?.(this.health / this.maxHealth);

        if (!this.alive) {
            playAnimation(this.boss, this.dieAnimation);
            return;
        }

        playAnimation(this.boss, this.hitAnimation);
        tween(this.boss)
            .to(0.07, { scale: v3(this.originalScale.x * 1.07, this.originalScale.y * 0.92, this.originalScale.z) })
            .to(0.1, { scale: this.originalScale })
            .call(() => playAnimation(this.boss, this.idleAnimation))
            .start();
    }
}
