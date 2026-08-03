import { _decorator, Component, Node, tween, v3 } from 'cc';
import { BossHealth } from './BossHealth';
import { findDeepChild, moveToWorld, playAnimation } from './FlowNodeUtil';
import { FlowUIController } from './FlowUIController';
import { WeaponType } from './WeaponRackController';

const { ccclass, property } = _decorator;

interface SoldierUnit {
    root: Node;
    model: Node;
    weapon: Node;
    type: WeaponType;
    slot: number;
    hp: number;
    alive: boolean;
    shoot: () => void;
}

/** Manages up to six soldiers, their shooting loops, HP, and boss counterattacks. */
@ccclass('SoldierSquadController')
export class SoldierSquadController extends Component {
    @property({ type: Node, tooltip: 'Customer FBX used by CustomerQueueController as its clone template.' })
    customer: Node | null = null;

    @property({ type: Node, tooltip: 'Old scene soldier preview hidden when runtime soldiers are used.' })
    legacySoldier: Node | null = null;

    @property({ tooltip: 'Civilian mesh hidden after receiving a gun.' })
    civilianBodyName = 'Body_01_blackjacket';

    @property({ tooltip: 'Soldier mesh shown after receiving a gun.' })
    soldierBodyName = '1';

    @property({ tooltip: 'Customer hand bone that receives the weapon.' })
    weaponSocketName = 'WP.R';

    @property({ tooltip: 'Maximum simultaneously active soldiers (used as fallback when soldierPositions is empty).' })
    maxSoldiers = 6;

    @property({ type: [Node], tooltip: 'SoldierPos nodes (SoldierHP0..SoldierHP5) — one per battle slot.' })
    soldierPositions: Node[] = [];

    @property({ tooltip: 'Soldier health measured in boss hits.' })
    soldierMaxHealth = 3;

    @property({ tooltip: 'Seconds between shots from each soldier.' })
    attackInterval = 1.15;

    @property({ tooltip: 'Damage caused by each shot.' })
    damagePerShot = 6;

    @property({ tooltip: 'Seconds between boss counterattacks.' })
    bossAttackInterval = 2.5;

    @property({ tooltip: 'Customer animation used for Gun1.' })
    gun1AttackAnimation = 'Attack_2';

    @property({ tooltip: 'Customer animation used for Gun2.' })
    gun2AttackAnimation = 'Attack_3';

    @property({ tooltip: 'Soldier idle animation.' })
    soldierIdleAnimation = 'Attack_2_Idle';

    private boss: BossHealth | null = null;
    private ui: FlowUIController | null = null;
    private worldCenter = v3();
    private slots: Array<SoldierUnit | null> = [null, null, null, null, null, null];

    /** Effective squad size: prefer soldierPositions count, fall back to maxSoldiers. */
    private get effectiveMax(): number {
        return this.soldierPositions.length > 0 ? this.soldierPositions.length : this.maxSoldiers;
    }

    initialize(boss: BossHealth | null, ui: FlowUIController, worldCenter: Readonly<{ x: number; y: number; z: number }>): void {
        this.boss = boss;
        this.ui = ui;
        this.worldCenter.set(worldCenter.x, worldCenter.y, worldCenter.z);
        if (this.customer) this.customer.active = false;
        if (this.legacySoldier) this.legacySoldier.active = false;
        this.schedule(this.bossAttack, this.bossAttackInterval);
    }

    get customerTemplate(): Node | null {
        return this.customer;
    }

    hasVacancy(): boolean {
        return this.slots.slice(0, this.effectiveMax).some((unit) => unit === null);
    }

    async enlist(root: Node, model: Node, weapon: Node, type: WeaponType): Promise<boolean> {
        const slot = this.slots.slice(0, this.effectiveMax).findIndex((unit) => unit === null);
        if (slot < 0) return false;

        const civilian = findDeepChild(model, this.civilianBodyName);
        const soldier  = findDeepChild(model, this.soldierBodyName);
        if (civilian) civilian.active = false;
        if (soldier)  soldier.active  = true;

        const socket = findDeepChild(model, this.weaponSocketName) ?? model;
        weapon.setParent(socket, false);
        weapon.setPosition(0, 0, 0);
        weapon.setRotationFromEuler(0, 0, 0);
        weapon.setScale(1, 1, 1);

        const unit: SoldierUnit = {
            root, model, weapon, type, slot,
            hp: this.soldierMaxHealth,
            alive: true,
            shoot: () => this.shoot(unit),
        };
        this.slots[slot] = unit;

        // Move to SoldierPos scene node, or fall back to hard-coded battle grid.
        const battleTarget = this.soldierPositions[slot]
            ? this.soldierPositions[slot].worldPosition.clone()
            : v3(
                this.worldCenter.x + [-120, -72, -24, 24, 72, 120][slot],
                this.worldCenter.y + [88, 105, 91, 91, 105, 88][slot],
                this.worldCenter.z,
            );

        playAnimation(model, 'Move');
        await moveToWorld(root, battleTarget, 0.72, true);
        root.setRotationFromEuler(0, 0, 0); // Face North facing boss
        playAnimation(model, this.soldierIdleAnimation);
        this.ui?.showSoldierHealth(slot, 1);
        this.scheduleOnce(() => {
            if (!unit.alive) return;
            unit.shoot();
            this.schedule(unit.shoot, this.attackInterval);
        }, 0.2 + slot * 0.08);
        return true;
    }

    onDestroy(): void {
        for (const unit of this.slots) if (unit) this.unschedule(unit.shoot);
        this.unschedule(this.bossAttack);
    }

    private shoot(unit: SoldierUnit): void {
        if (!unit.alive || !this.boss?.alive) {
            this.unschedule(unit.shoot);
            return;
        }
        playAnimation(unit.model, unit.type === WeaponType.Gun1 ? this.gun1AttackAnimation : this.gun2AttackAnimation);
        const rest = unit.weapon.position.clone();
        tween(unit.weapon)
            .by(0.06, { position: v3(0, 0, -0.12) })
            .to(0.08, { position: rest })
            .start();
        this.scheduleOnce(() => {
            if (!unit.alive) return;
            this.boss?.takeDamage(this.damagePerShot);
            playAnimation(unit.model, this.soldierIdleAnimation);
        }, 0.18);
    }

    private bossAttack = (): void => {
        if (!this.boss?.alive) return;
        const targets = this.slots.filter((unit): unit is SoldierUnit => !!unit?.alive);
        if (targets.length === 0) return;
        const target = targets[Math.floor(Math.random() * targets.length)];
        this.boss.playAttack();
        this.scheduleOnce(() => this.damageSoldier(target), 0.42);
    };

    private damageSoldier(unit: SoldierUnit): void {
        if (!unit.alive) return;
        unit.hp--;
        this.ui?.showSoldierHealth(unit.slot, unit.hp / this.soldierMaxHealth);
        playAnimation(unit.model, 'Attack_1');
        tween(unit.root)
            .by(0.07, { position: v3(8, 0, 0) })
            .by(0.07, { position: v3(-16, 0, 0) })
            .by(0.07, { position: v3(8, 0, 0) })
            .start();
        if (unit.hp <= 0) this.kill(unit);
    }

    private kill(unit: SoldierUnit): void {
        unit.alive = false;
        this.unschedule(unit.shoot);
        this.slots[unit.slot] = null;
        this.ui?.hideSoldierHealth(unit.slot);
        tween(unit.root)
            .to(0.3, { scale: v3(0, 0, 0), eulerAngles: v3(0, 0, 90) })
            .call(() => unit.root.destroy())
            .start();
    }
}
