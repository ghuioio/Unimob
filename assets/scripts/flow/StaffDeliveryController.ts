import { _decorator, Component, Node, v3, Vec3 } from 'cc';
import { findDeepChild, moveToWorld, playAnimation, waitSeconds } from './FlowNodeUtil';
import { FlowUIController } from './FlowUIController';
import { WeaponRackController, WeaponType } from './WeaponRackController';

const { ccclass, property } = _decorator;

/** The single Staff/Chef walks to a machine, manufactures, then moves to the matching StaffPos to deliver. */
@ccclass('StaffDeliveryController')
export class StaffDeliveryController extends Component {
    @property({ type: Node, tooltip: 'Staff FBX instance.' })
    staff: Node | null = null;

    @property({ tooltip: 'Staff walking animation.' })
    moveAnimation = 'Move 1';

    @property({ tooltip: 'Staff manufacturing animation.' })
    manufactureAnimation = 'Manufacture';

    @property({ tooltip: 'Staff idle animation.' })
    idleAnimation = 'Idle';

    @property({ tooltip: 'Bone on Staff that holds the completed gun.' })
    carrySocketName = 'WP.R';

    @property({ tooltip: 'Seconds for each walking leg.' })
    moveDuration = 0.62;

    @property({ tooltip: 'Seconds spent manufacturing each gun.' })
    manufacturingDuration = 0.85;

    @property({ tooltip: 'Where Staff stands relative to a machine.' })
    machineOffset = v3(0, 50, 0);

    @property({ type: [Node], tooltip: 'StaffPos nodes (Order0..Order3) — staff walks to the slot-matching node to deliver the gun.' })
    staffPositions: Node[] = [];

    @property({ tooltip: 'Fallback offset from the customer position when the slot StaffPos node is not wired.' })
    deliveryOffset = v3(42, -12, 0);

    @property({ tooltip: 'Gun position while held by Staff.' })
    carriedGunPosition = v3(0, 0, 0);

    @property({ tooltip: 'Gun rotation while held by Staff.' })
    carriedGunEuler = v3(0, 0, 0);

    @property({ tooltip: 'Gun scale while held by Staff.' })
    carriedGunScale = v3(1, 1, 1);

    @property({ tooltip: 'Staff facing angle while delivering a gun.' })
    deliveryFacingZ = 90;

    private home = new Vec3();
    private movementRoot: Node | null = null;
    private busy = false;

    initialize(): void {
        if (this.movementRoot || !this.staff || !this.staff.parent) return;
        const originalParent = this.staff.parent;
        const root = new Node(`${this.staff.name}_MovementRoot`);
        originalParent.addChild(root);
        root.setWorldPosition(this.staff.worldPosition);
        this.staff.setParent(root, true);
        this.movementRoot = root;
        this.home.set(root.worldPosition);
        playAnimation(this.staff, this.idleAnimation);
    }

    /**
     * @param customer   Movement-root node of the receiving customer.
     * @param slot       OrderPos slot index — used to look up the matching StaffPos node.
     * @param type       Gun type being manufactured.
     * @param rack       Weapon rack reference.
     * @param ui         UI controller reference.
     * @param onDelivered Callback after the gun is handed to the customer.
     */
    async serve(
        customer: Node,
        slot: number,
        type: WeaponType,
        rack: WeaponRackController,
        ui: FlowUIController,
        onDelivered: (weapon: Node) => Promise<void>,
    ): Promise<Node | null> {
        if (this.busy || !this.staff || !this.movementRoot) return null;
        this.busy = true;

        // 1. Walk to the machine and manufacture.
        const machine = rack.getStationPosition(type).add(this.machineOffset);
        playAnimation(this.staff, this.moveAnimation);
        await moveToWorld(this.movementRoot, machine, this.moveDuration);
        playAnimation(this.staff, this.manufactureAnimation);
        const progress = ui.playMachineProgress(type, this.manufacturingDuration);
        const weapon = await rack.manufacture(type, this.manufacturingDuration);
        await progress;
        if (!weapon) {
            await this.returnHome();
            this.busy = false;
            return null;
        }

        // 2. Carry gun to the matching StaffPos slot (or fall back to customer offset).
        this.attachToStaff(weapon);
        await waitSeconds(this, 0.12);
        playAnimation(this.staff, this.moveAnimation);

        const deliveryTarget = this.staffPositions[slot]
            ? this.staffPositions[slot].worldPosition.clone()
            : customer.worldPosition.clone().add(this.deliveryOffset);

        await moveToWorld(this.movementRoot, deliveryTarget, this.moveDuration, true);
        this.movementRoot.setRotationFromEuler(0, 0, this.deliveryFacingZ);
        playAnimation(this.staff, this.idleAnimation);
        await waitSeconds(this, 0.12);

        // 3. Trigger enlistment (customer → soldier) then return home.
        await onDelivered(weapon);
        await this.returnHome();
        this.busy = false;
        return weapon;
    }

    private async returnHome(): Promise<void> {
        if (!this.staff || !this.movementRoot) return;
        playAnimation(this.staff, this.moveAnimation);
        await moveToWorld(this.movementRoot, this.home, this.moveDuration, true);
        this.movementRoot.setRotationFromEuler(0, 0, 180); // Face South at home
        playAnimation(this.staff, this.idleAnimation);
    }

    private attachToStaff(weapon: Node): void {
        const socket = findDeepChild(this.staff, this.carrySocketName) ?? this.staff!;
        weapon.setParent(socket, false);
        weapon.setPosition(this.carriedGunPosition);
        weapon.setRotationFromEuler(this.carriedGunEuler);
        weapon.setScale(this.carriedGunScale);
    }
}
