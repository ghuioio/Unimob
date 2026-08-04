import { _decorator, Component, instantiate, Node, v3 } from 'cc';
import { findDeepChild, moveToWorld, playAnimation } from './FlowNodeUtil';
import { FlowUIController } from './FlowUIController';
import { SoldierSquadController } from './SoldierShooter';
import { StaffDeliveryController } from './StaffDeliveryController';
import { WeaponRackController, WeaponType } from './WeaponRackController';

const { ccclass, property } = _decorator;

interface CustomerUnit {
    root: Node;
    model: Node;
    slot: number;
    ready: boolean;
    inService: boolean;
}

export interface QueueDependencies {
    rack: WeaponRackController;
    staff: StaffDeliveryController;
    squad: SoldierSquadController;
    ui: FlowUIController;
    worldCenter: Readonly<{ x: number; y: number; z: number }>;
    onOrderComplete: (totalOrders: number) => void;
}

/** Spawns customers sequentially from SpawnCustomerPos into OrderPos slots 0→1→2→3 (max 4), one every spawnInterval seconds. */
@ccclass('CustomerQueueController')
export class CustomerQueueController extends Component {
    @property({ tooltip: 'Seconds between customer spawn attempts.' })
    spawnInterval = 3.0;

    @property({ tooltip: 'Seconds to receive the customer order.' })
    orderDuration = 0.58;

    @property({ type: Node, tooltip: 'World node that customers spawn from (SpawnCustomerPos).' })
    spawnCustomerPos: Node | null = null;

    @property({ type: [Node], tooltip: 'OrderPos slots (Order0..Order3) customers walk to (max 4).' })
    orderPositions: Node[] = [];

    @property({ tooltip: 'Customer facing angle after arriving at an order position.' })
    orderFacingZ = 180;

    private deps: QueueDependencies | null = null;
    private template: Node | null = null;
    private slots: Array<CustomerUnit | null> = [null, null, null, null];
    private running = false;
    private staffBusy = false;
    private servedOrders = 0;
    /** Round-robin index: which OrderPos slot to fill next (0→1→2→3→0…). */
    private nextSpawnSlot = 0;

    initialize(template: Node | null, dependencies: QueueDependencies): void {
        this.template = template;
        this.deps = dependencies;
        if (this.template) this.template.active = false;

        // Clamp to orderPositions count (max 4); fall back to 4 if not yet wired.
        const count = Math.min(4, this.orderPositions.length > 0 ? this.orderPositions.length : 4);
        this.slots = new Array(count).fill(null);

        // Only tryServeNext runs from the start; spawnCustomer is started by setRunning.
        this.schedule(this.tryServeNext, 0.12);
    }

    setRunning(value: boolean): void {
        this.running = value;
        if (value) {
            // Start from slot 0 every time the queue is enabled.
            this.nextSpawnSlot = 0;
            this.unschedule(this.spawnCustomer);
            this.spawnCustomer();                                   // fill slot 0 immediately
            this.schedule(this.spawnCustomer, this.spawnInterval);  // then slot 1, 2, 3, 0 … every 3 s
        } else {
            this.unschedule(this.spawnCustomer);
        }
    }

    stopQueue(): void {
        this.running = false;
    }

    private spawnCustomer = (): void => {
        if (!this.running || !this.template || !this.template.parent || !this.deps) return;

        // Round-robin: try the next slot in the cycle.
        const slot = this.nextSpawnSlot;
        if (this.slots[slot] !== null) return; // Slot still occupied — skip this tick, retry same slot next time.

        // Advance the counter BEFORE spawning so the next tick targets the following slot.
        this.nextSpawnSlot = (slot + 1) % this.slots.length;

        // Spawn origin: SpawnCustomerPos scene node, or a world-space fallback.
        const spawnPos = this.spawnCustomerPos
            ? this.spawnCustomerPos.worldPosition.clone()
            : v3(this.deps.worldCenter.x, this.deps.worldCenter.y - 390, this.deps.worldCenter.z);

        const model = instantiate(this.template) as Node;
        model.name = `Customer_Runtime_${Date.now()}_${slot}`;
        this.template.parent.addChild(model);
        model.active = true;

        const root = new Node(`${model.name}_MovementRoot`);
        this.template.parent.addChild(root);
        root.setWorldPosition(spawnPos);
        model.setParent(root, false);
        model.setPosition(0, 0, 0);

        const civilian = findDeepChild(model, this.deps.squad.civilianBodyName);
        if (civilian) civilian.active = true;
        this.deps.squad.hideWeaponVisuals(model);

        const unit: CustomerUnit = { root, model, slot, ready: false, inService: false };
        this.slots[slot] = unit;

        playAnimation(model, 'Move');
        void moveToWorld(root, this.slotPosition(slot), 0.72, true).then(() => {
            if (!root.isValid) return;
            unit.ready = true;
            root.setRotationFromEuler(0, 0, this.orderFacingZ); // Turn South facing staff/order counter
            playAnimation(model, 'Idle');
        });
    };

    private tryServeNext = (): void => {
        if (!this.running || this.staffBusy || !this.deps?.squad.hasVacancy()) return;
        const unit = this.slots.find((candidate) => candidate?.ready && !candidate.inService);
        if (!unit) return;
        this.staffBusy = true;
        unit.inService = true;
        void this.processOrder(unit);
    };

    private async processOrder(unit: CustomerUnit): Promise<void> {
        const deps = this.deps;
        if (!deps || !unit.root.isValid) {
            this.staffBusy = false;
            return;
        }

        // Customer is already at their OrderPos slot — show order progress in place.
        playAnimation(unit.model, 'Idle');
        await deps.ui.playOrderProgress(unit.slot, this.orderDuration);

        const useGun2 = deps.rack.isUnlocked(2) && this.servedOrders % 2 === 1;
        const type = useGun2 ? WeaponType.Gun2 : WeaponType.Gun1;
        let completed = false;

        const weapon = await deps.staff.serve(unit.root, unit.slot, type, deps.rack, deps.ui, async (deliveredWeapon) => {
            if (!unit.root.isValid) return;
            this.slots[unit.slot] = null;
            this.servedOrders++;
            await deps.squad.enlist(unit.root, unit.model, deliveredWeapon, type);
            deps.onOrderComplete(this.servedOrders);
            completed = true;
        });

        if (!weapon || !completed) {
            unit.inService = false;
            this.staffBusy = false;
            return;
        }
        this.staffBusy = false;
        // The scheduled spawnCustomer() already drives re-spawning every 3 s.
    }

    /** World position for the given OrderPos slot. Falls back to numeric offsets if nodes not wired. */
    private slotPosition(slot: number) {
        if (this.orderPositions[slot]) {
            return this.orderPositions[slot].worldPosition.clone();
        }
        const center = this.deps!.worldCenter;
        return v3(center.x - 210 + slot * 84, center.y - 91, center.z);
    }
}
