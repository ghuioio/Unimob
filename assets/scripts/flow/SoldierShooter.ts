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
    usesIntegratedWeapon: boolean;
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

    @property({ tooltip: 'The customer FBX full-body mesh, retained after the gun is equipped.' })
    civilianBodyName = 'Body_01_blackjacket';

    @property({ tooltip: 'Knife mesh on the customer model. It is never equipped by a recruited soldier.' })
    knifeVisualName = '1';

    @property({ tooltip: 'Gun1 mesh on the customer model.' })
    gun1VisualName = '2';

    @property({ tooltip: 'Gun2 mesh on the customer model.' })
    gun2VisualName = '3';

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

        // This asset has only one complete body mesh. Nodes 1/2/3 are the
        // knife/Gun1/Gun2 meshes, so retain the body and switch only the gun.
        const civilian = findDeepChild(model, this.civilianBodyName);
        if (civilian) civilian.active = true;

        // The FBX contains three overlapping hand-held variants: 1 = knife,
        // 2 = Gun1, and 3 = Gun2. Use the mesh matching the delivered gun and
        // never leave the knife visible after enlistment.
        const integratedWeapon = this.selectWeaponVisual(model, type);
        const usesIntegratedWeapon = !!integratedWeapon;
        if (integratedWeapon) {
            weapon.destroy(); // Delivery prop is replaced by the rigged FBX weapon.
        } else {
            const socket = findDeepChild(model, this.weaponSocketName) ?? model;
            weapon.setParent(socket, false);
            weapon.setPosition(0, 0, 0);
            weapon.setRotationFromEuler(0, 0, 0);
            weapon.setScale(1, 1, 1);
        }

        const equippedWeapon = integratedWeapon ?? weapon;

        const unit: SoldierUnit = {
            root, model, weapon: equippedWeapon, usesIntegratedWeapon, type, slot,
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
        this.ui?.showSoldierHealth(slot, 1, model);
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
        if (!unit.usesIntegratedWeapon) {
            const rest = unit.weapon.position.clone();
            tween(unit.weapon)
                .by(0.06, { position: v3(0, 0, -0.12) })
                .to(0.08, { position: rest })
                .start();
        }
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

    /** Select one embedded weapon variant and hide the other two. */
    selectWeaponVisual(model: Node, type: WeaponType): Node | null {
        // The FBX's scene instance renames these nodes to knife/gun1/gun3,
        // while the source FBX exposes them as 1/2/3. Support both forms.
        const knife = this.findWeaponVisual(model, this.knifeVisualName, 'knife', '1');
        const gun1 = this.findWeaponVisual(model, this.gun1VisualName, 'gun1', '2');
        const gun2 = this.findWeaponVisual(model, this.gun2VisualName, 'gun3', 'gun2', '3');
        if (knife) knife.active = false;
        if (gun1) gun1.active = type === WeaponType.Gun1;
        if (gun2) gun2.active = type === WeaponType.Gun2;
        return type === WeaponType.Gun1 ? gun1 : gun2;
    }

    /** Hide every embedded weapon while this unit is still a civilian. */
    hideWeaponVisuals(model: Node): void {
        const knife = this.findWeaponVisual(model, this.knifeVisualName, 'knife', '1');
        const gun1 = this.findWeaponVisual(model, this.gun1VisualName, 'gun1', '2');
        const gun2 = this.findWeaponVisual(model, this.gun2VisualName, 'gun3', 'gun2', '3');
        if (knife) knife.active = false;
        if (gun1) gun1.active = false;
        if (gun2) gun2.active = false;
    }

    private findWeaponVisual(model: Node, ...names: string[]): Node | null {
        for (const name of names) {
            const visual = findDeepChild(model, name);
            if (visual) return visual;
        }
        return null;
    }
}
