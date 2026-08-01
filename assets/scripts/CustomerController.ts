import {
    _decorator,
    Component,
    instantiate,
    Node,
    ParticleSystem,
    Prefab,
    SkeletalAnimation,
    v3,
    Vec3,
} from 'cc';
const { ccclass, property } = _decorator;

@ccclass('CustomerController')
export class CustomerController extends Component {
    @property(Node)
    normalPart: Node | null = null;

    @property(Node)
    armyPart: Node | null = null;

    @property(Node)
    ideaRoot: Node | null = null;

    @property(Node)
    weapon1Visual: Node | null = null;

    @property(Node)
    weapon2Visual: Node | null = null;

    @property(Node)
    shootPos: Node | null = null;

    @property(ParticleSystem)
    transformSmoke: ParticleSystem | null = null;

    @property(Prefab)
    muzzleFxPrefab: Prefab | null = null;

    weaponIndex = 1;
    hp = 3;

    private normalAnimation: SkeletalAnimation | null = null;
    private armyAnimation: SkeletalAnimation | null = null;

    start(): void {
        this.normalAnimation = this.normalPart?.getComponent(SkeletalAnimation) ?? null;
        this.armyAnimation = this.armyPart?.getComponent(SkeletalAnimation) ?? null;
    }

    faceToward(worldTarget: Vec3): void {
        const p = this.node.worldPosition;
        const angle = Math.atan2(worldTarget.z - p.z, worldTarget.x - p.x);
        this.node.setRotationFromEuler(v3(0, angle / Math.PI * -180 + 90, 0));
    }

    run(): void {
        this.normalAnimation?.play('Move');
        this.armyAnimation?.play('Move');
    }

    idle(): void {
        this.normalAnimation?.play('Idle');
        this.armyAnimation?.play('Idle');
    }

    showOrder(weaponIndex: number): void {
        this.weaponIndex = weaponIndex;
        if (!this.ideaRoot) return;

        for (const child of this.ideaRoot.children) child.active = false;
        const icon = this.ideaRoot.getChildByName(String(weaponIndex));
        if (icon) icon.active = true;
        this.ideaRoot.active = true;
        this.ideaRoot.setScale(v3(1, 1, 1));
    }

    transformToSoldier(): void {
        this.transformSmoke?.play();
        if (this.ideaRoot) this.ideaRoot.active = false;
        if (this.normalPart) this.normalPart.active = false;
        if (this.armyPart) this.armyPart.active = true;
        if (this.weapon1Visual) this.weapon1Visual.active = this.weaponIndex === 1;
        if (this.weapon2Visual) this.weapon2Visual.active = this.weaponIndex === 2;
        this.idle();
    }

    playAttack(): void {
        if (this.weaponIndex === 1) {
            this.armyAnimation?.play('Attack_2');
        } else {
            this.armyAnimation?.play('Attack_3');
        }
    }

    playMuzzleFx(): void {
        if (!this.muzzleFxPrefab || !this.shootPos) return;
        const fx = instantiate(this.muzzleFxPrefab);
        this.shootPos.addChild(fx);
        fx.getComponent(ParticleSystem)?.play();
    }

    takeDamage(amount: number): boolean {
        this.hp = Math.max(0, this.hp - amount);
        return this.hp <= 0;
    }
}
