import { _decorator, Component, SkeletalAnimation, v3, Vec3 } from 'cc';
const { ccclass } = _decorator;

@ccclass('ChefController')
export class ChefController extends Component {
    busy = false;
    private animation: SkeletalAnimation | null = null;

    start(): void {
        this.animation = this.getComponent(SkeletalAnimation);
    }

    faceToward(worldTarget: Vec3): void {
        const p = this.node.worldPosition;
        const angle = Math.atan2(worldTarget.z - p.z, worldTarget.x - p.x);
        this.node.setRotationFromEuler(v3(0, angle / Math.PI * -180 + 90, 0));
    }

    run(): void {
        this.animation?.play('Move 1');
    }

    idle(): void {
        this.animation?.play('Idle');
    }

    manufacture(): void {
        this.animation?.play('Manufacture');
    }
}
