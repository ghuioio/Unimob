import { _decorator, Component, Enum, instantiate, Node, tween, v3, Vec3 } from 'cc';
import { waitSeconds } from './FlowNodeUtil';

const { ccclass, property } = _decorator;

export enum WeaponType {
    Gun1 = 1,
    Gun2 = 2,
}
Enum(WeaponType);

/** Owns station unlock state and creates one weapon for each order. */
@ccclass('WeaponRackController')
export class WeaponRackController extends Component {
    @property({ type: Node, tooltip: 'Machine that manufactures Gun1.' })
    slotGun1: Node | null = null;

    @property({ type: Node, tooltip: 'Machine that manufactures Gun2.' })
    slotGun2: Node | null = null;

    @property({ type: Node, tooltip: 'Loose Gun1 FBX used as a clone template.' })
    gun1Template: Node | null = null;

    @property({ type: Node, tooltip: 'Loose Gun2 FBX used as a clone template.' })
    gun2Template: Node | null = null;

    @property({ tooltip: 'Weapon pop animation time after manufacturing.' })
    spawnDuration = 0.3;

    @property({ tooltip: 'Weapon output offset above the machine.' })
    outputOffset = v3(0, 42, 18);

    @property({ type: Node, tooltip: 'Hint1 scene node — HopMoKhoa (Station 1 unlock button) is positioned here.' })
    hint1Node: Node | null = null;

    @property({ type: Node, tooltip: 'Hint2 scene node — HopMoKhoa clone (Station 2 unlock button) is positioned here.' })
    hint2Node: Node | null = null;

    @property({ type: Node, tooltip: 'Hint3 scene node — reserved for future use.' })
    hint3Node: Node | null = null;

    private unlock1: Node | null = null;
    private unlock2: Node | null = null;
    private station1Unlocked = false;
    private station2Unlocked = false;

    initialize(unlockTemplate: Node | null): void {
        this.unlock1 = unlockTemplate;
        this.slotGun1 && (this.slotGun1.active = false);
        this.slotGun2 && (this.slotGun2.active = false);
        this.gun1Template && (this.gun1Template.active = false);
        this.gun2Template && (this.gun2Template.active = false);

        // Position the original HopMoKhoa at Hint1 (if wired).
        if (this.unlock1 && this.hint1Node) {
            this.unlock1.setWorldPosition(this.hint1Node.worldPosition);
        }

        // Clone a second HopMoKhoa and place it at Hint2 (if wired).
        if (unlockTemplate?.parent) {
            this.unlock2 = instantiate(unlockTemplate) as Node;
            this.unlock2.name = 'HopMoKhoa_Station2';
            unlockTemplate.parent.addChild(this.unlock2);

            if (this.hint2Node) {
                // Place at Hint2 scene node.
                this.unlock2.setWorldPosition(this.hint2Node.worldPosition);
            } else if (this.slotGun1 && this.slotGun2) {
                // Fallback: mirror the Hint1 offset onto slotGun2.
                const offset = unlockTemplate.worldPosition.clone().subtract(this.slotGun1.worldPosition);
                this.unlock2.setWorldPosition(this.slotGun2.worldPosition.clone().add(offset));
            }
        }

        if (this.unlock1) this.unlock1.active = false;
        if (this.unlock2) this.unlock2.active = false;
    }

    showUnlock(station: 1 | 2): Node | null {
        const unlock = station === 1 ? this.unlock1 : this.unlock2;
        if (unlock) {
            unlock.active = true;
            const scale = unlock.scale.clone();
            unlock.setScale(Vec3.ZERO);
            tween(unlock).to(0.28, { scale }, { easing: 'backOut' }).start();
        }
        return unlock;
    }

    unlockStation(station: 1 | 2): void {
        if (station === 1) {
            this.station1Unlocked = true;
            if (this.unlock1) this.unlock1.active = false;
            if (this.slotGun1) this.slotGun1.active = true;
            return;
        }
        this.station2Unlocked = true;
        if (this.unlock2) this.unlock2.active = false;
        if (this.slotGun2) this.slotGun2.active = true;
    }

    isUnlocked(station: 1 | 2): boolean {
        return station === 1 ? this.station1Unlocked : this.station2Unlocked;
    }

    getUnlockNode(station: 1 | 2): Node | null {
        return station === 1 ? this.unlock1 : this.unlock2;
    }

    getStationPosition(type: WeaponType): Vec3 {
        const station = type === WeaponType.Gun1 ? this.slotGun1 : this.slotGun2;
        return station?.worldPosition.clone() ?? this.node.worldPosition.clone();
    }

    async manufacture(type: WeaponType, duration: number): Promise<Node | null> {
        if (!this.isUnlocked(type === WeaponType.Gun1 ? 1 : 2)) return null;
        const station = type === WeaponType.Gun1 ? this.slotGun1 : this.slotGun2;
        const template = type === WeaponType.Gun1 ? this.gun1Template : this.gun2Template;
        if (!station || !template || !template.parent) return null;

        await waitSeconds(this, duration);
        const weapon = instantiate(template) as Node;
        weapon.name = `${template.name}_Order_${Date.now()}`;
        template.parent.addChild(weapon);
        weapon.active = true;
        weapon.setWorldPosition(station.worldPosition);
        const finalScale = weapon.scale.clone();
        const output = station.worldPosition.clone().add(this.outputOffset);
        weapon.setScale(Vec3.ZERO);
        await new Promise<void>((resolve) => {
            tween(weapon)
                .to(this.spawnDuration, { worldPosition: output, scale: finalScale }, { easing: 'backOut' })
                .call(resolve)
                .start();
        });
        return weapon;
    }
}
