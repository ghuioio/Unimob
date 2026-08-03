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

/** Spawns at most six FBX customers and feeds them one-by-one to the single Staff. */
@ccclass('CustomerQueueController')
export class CustomerQueueController extends Component {
    @property({ tooltip: 'Maximum customers waiting or being served.' })
    maxCustomers = 6;

    @property({ tooltip: 'Seconds between customer spawn attempts.' })
    spawnInterval = 0.62;

    @property({ tooltip: 'Seconds to receive the customer order.' })
    orderDuration = 0.58;

    @property({ tooltip: 'Horizontal position of the first queue slot.' })
    firstQueueX = -210;

    @property({ tooltip: 'Distance between the six queue slots.' })
    queueSpacing = 84;

    @property({ tooltip: 'Queue row vertical position relative to World.' })
    queueY = -91;

    @property({ tooltip: 'Service row vertical position relative to World.' })
    serviceY = -48;

    @property({ tooltip: 'Customer spawn position relative to World.' })
    spawnOffset = v3(0, -390, 0);

    private deps: QueueDependencies | null = null;
    private template: Node | null = null;
    private slots: Array<CustomerUnit | null> = [null, null, null, null, null, null];
    private running = false;
    private staffBusy = false;
    private servedOrders = 0;

    initialize(template: Node | null, dependencies: QueueDependencies): void {
        this.template = template;
        this.deps = dependencies;
        if (this.template) this.template.active = false;
        this.schedule(this.spawnCustomer, this.spawnInterval);
        this.schedule(this.tryServeNext, 0.12);
    }

    setRunning(value: boolean): void {
        this.running = value;
        if (value) {
            this.spawnCustomer();
            this.scheduleOnce(() => this.spawnCustomer(), 0.2);
            this.scheduleOnce(() => this.spawnCustomer(), 0.4);
        }
    }

    stopQueue(): void {
        this.running = false;
    }

    private spawnCustomer = (): void => {
        if (!this.running || !this.template || !this.template.parent || !this.deps) return;
        const limit = Math.min(6, Math.max(1, Math.floor(this.maxCustomers)));
        const slot = this.slots.slice(0, limit).findIndex((unit) => unit === null);
        if (slot < 0) return;

        const model = instantiate(this.template) as Node;
        model.name = `Customer_Runtime_${Date.now()}_${slot}`;
        this.template.parent.addChild(model);
        model.active = true;
        const root = new Node(`${model.name}_MovementRoot`);
        this.template.parent.addChild(root);
        root.setWorldPosition(v3(
            this.deps.worldCenter.x + this.spawnOffset.x,
            this.deps.worldCenter.y + this.spawnOffset.y,
            this.deps.worldCenter.z + this.spawnOffset.z,
        ));
        model.setParent(root, false);
        model.setPosition(0, 0, 0);

        const civilian = findDeepChild(model, this.deps.squad.civilianBodyName);
        const soldier = findDeepChild(model, this.deps.squad.soldierBodyName);
        if (civilian) civilian.active = true;
        if (soldier) soldier.active = false;

        const unit: CustomerUnit = { root, model, slot, ready: false, inService: false };
        this.slots[slot] = unit;
        playAnimation(model, 'Move');
        void moveToWorld(root, this.queuePosition(slot), 0.72).then(() => {
            if (!root.isValid) return;
            unit.ready = true;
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

        playAnimation(unit.model, 'Move');
        await moveToWorld(unit.root, this.servicePosition(unit.slot), 0.32);
        playAnimation(unit.model, 'Idle');
        await deps.ui.playOrderProgress(unit.slot, this.orderDuration);

        const useGun2 = deps.rack.isUnlocked(2) && this.servedOrders % 2 === 1;
        const type = useGun2 ? WeaponType.Gun2 : WeaponType.Gun1;
        let completed = false;
        const weapon = await deps.staff.serve(unit.root, type, deps.rack, deps.ui, async (deliveredWeapon) => {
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
        this.spawnCustomer();
    }

    private queuePosition(slot: number) {
        const center = this.deps!.worldCenter;
        return v3(center.x + this.firstQueueX + slot * this.queueSpacing, center.y + this.queueY, center.z);
    }

    private servicePosition(slot: number) {
        const center = this.deps!.worldCenter;
        return v3(center.x + this.firstQueueX + slot * this.queueSpacing, center.y + this.serviceY, center.z);
    }
}
