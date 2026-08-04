import {
    _decorator,
    Camera,
    Color,
    Component,
    EventMouse,
    EventTouch,
    find,
    input,
    Input,
    Layers,
    Node,
    profiler,
    ResolutionPolicy,
    tween,
    Vec2,
    Vec3,
    view,
} from 'cc';
import { BossHealth } from './flow/BossHealth';
import { CustomerQueueController } from './flow/CustomerQueueController';
import { FlowUIController } from './flow/FlowUIController';
import { findDeepChild, waitSeconds } from './flow/FlowNodeUtil';
import { SoldierSquadController } from './flow/SoldierShooter';
import { StaffDeliveryController } from './flow/StaffDeliveryController';
import { WeaponRackController } from './flow/WeaponRackController';
import { PlayableSDK } from './PlayableSDK';

const { ccclass, property } = _decorator;

enum FlowState {
    Intro,
    WaitUnlock1,
    Running1,
    WaitUnlock2,
    Running2,
    Cta,
}

/** Scene-level coordinator. Every gameplay responsibility stays in a focused component. */
@ccclass('PlayableGameController')
export class PlayableGameController extends Component {
    @property({ type: Camera, tooltip: 'Main orthographic camera.' })
    mainCamera: Camera | null = null;

    @property({ type: Node, tooltip: 'HopMoKhoa FBX used for the first unlock and cloned for station 2.' })
    unlockButton: Node | null = null;

    @property({ tooltip: 'Coins available when the playable starts.' })
    startingCoins = 50;

    @property({ tooltip: 'Cost of each station unlock.' })
    stationCost = 50;

    @property({ tooltip: 'Coins awarded for every completed weapon order.' })
    customerReward = 25;

    @property({ tooltip: 'Completed orders required to reveal station 2.' })
    station2AfterOrders = 2;

    @property({ tooltip: 'Completed orders required to reveal the CTA.' })
    ctaAfterOrders = 5;

    @property({ tooltip: 'Screen-space radius of an unlock model.' })
    unlockTapRadius = 180;

    @property({ tooltip: 'Allow any tap while an unlock tutorial is visible.' })
    unlockOnFirstTap = true;

    @property({ tooltip: 'Landscape authored width.' })
    designWidth = 1920;

    @property({ tooltip: 'Landscape authored height.' })
    designHeight = 1080;

    @property({ tooltip: 'Gameplay orthographic camera height.' })
    gameplayOrthoHeight = 540;

    @property({ tooltip: 'Boss intro orthographic camera height.' })
    introOrthoHeight = 250;

    @property({ tooltip: 'Seconds used by the camera transition from boss to gameplay.' })
    introMoveDuration = 1.15;

    @property({ tooltip: 'Hide the old generated placeholder nodes under World.' })
    hideLegacyWorld = true;

    private state = FlowState.Intro;
    private money = 50;
    private completedOrders = 0;
    private rack: WeaponRackController | null = null;
    private staff: StaffDeliveryController | null = null;
    private squad: SoldierSquadController | null = null;
    private boss: BossHealth | null = null;
    private queue: CustomerQueueController | null = null;
    private ui: FlowUIController | null = null;
    private screenPoint = new Vec3();

    onLoad(): void {
        profiler.hideStats();
        view.resizeWithBrowserSize(true);
        view.setDesignResolutionSize(this.designWidth, this.designHeight, ResolutionPolicy.FIXED_HEIGHT);
        this.configureCamera();

        if (this.hideLegacyWorld) for (const child of this.node.children) child.active = false;

        this.rack = this.getComponent(WeaponRackController);
        this.staff = this.getComponent(StaffDeliveryController);
        this.squad = this.getComponent(SoldierSquadController);
        this.boss = this.getComponent(BossHealth);
        this.queue = this.getComponent(CustomerQueueController) ?? this.node.addComponent(CustomerQueueController);
        this.ui = this.getComponent(FlowUIController) ?? this.node.addComponent(FlowUIController);

        try {
            const canvas = find('Canvas');
            if (canvas) {
                if (this.queue) {
                    if (!this.queue.spawnCustomerPos) {
                        this.queue.spawnCustomerPos = find('SpawnCustomerPos', canvas);
                    }
                    if (!this.queue.orderPositions || this.queue.orderPositions.length === 0) {
                        const orderPosParent = find('OrderPos', canvas);
                        if (orderPosParent) {
                            this.queue.orderPositions = orderPosParent.children.slice();
                        }
                    }
                }
                if (this.staff && (!this.staff.staffPositions || this.staff.staffPositions.length === 0)) {
                    const staffPosParent = find('StaffPos', canvas);
                    if (staffPosParent) {
                        this.staff.staffPositions = staffPosParent.children.slice();
                    }
                }
                if (this.squad && (!this.squad.soldierPositions || this.squad.soldierPositions.length === 0)) {
                    const soldierPosParent = find('SoldierPos', canvas);
                    if (soldierPosParent) {
                        this.squad.soldierPositions = soldierPosParent.children.slice();
                    }
                }
            }
        } catch (e) {
            console.warn('Auto-wire scene nodes skipped:', e);
        }

        this.money = this.startingCoins;
        this.ui.initialize(this.money);
        this.ui.setBossHealthTarget(this.boss?.boss ?? null);
        this.boss?.initialize((fraction) => this.ui?.setBossHealth(fraction));
        this.rack?.initialize(this.unlockButton);
        this.staff?.initialize();
        this.squad?.initialize(this.boss, this.ui, this.node.worldPosition);

        if (this.queue && this.rack && this.staff && this.squad) {
            this.queue.initialize(this.squad.customerTemplate, {
                rack: this.rack,
                staff: this.staff,
                squad: this.squad,
                ui: this.ui,
                worldCenter: this.node.worldPosition,
                onOrderComplete: (total) => this.onOrderComplete(total),
            });
        }

        input.on(Input.EventType.TOUCH_START, this.onPointerDown, this);
        input.on(Input.EventType.MOUSE_DOWN, this.onPointerDown, this);
    }

    start(): void {
        PlayableSDK.gameReady();
        void this.playIntro();
    }

    onDestroy(): void {
        input.off(Input.EventType.TOUCH_START, this.onPointerDown, this);
        input.off(Input.EventType.MOUSE_DOWN, this.onPointerDown, this);
    }

    private configureCamera(): void {
        if (!this.mainCamera) return;
        this.mainCamera.projection = Camera.ProjectionType.ORTHO;
        this.mainCamera.orthoHeight = this.gameplayOrthoHeight;
        this.mainCamera.near = 1;
        this.mainCamera.far = 2000;
        this.mainCamera.clearFlags = Camera.ClearFlag.SOLID_COLOR;
        this.mainCamera.clearColor = new Color(148, 216, 238, 255);
        this.mainCamera.visibility |= Layers.BitMask.DEFAULT;
    }

    private async playIntro(): Promise<void> {
        if (!this.mainCamera || !this.boss?.boss) {
            this.finishIntro();
            return;
        }
        const cameraNode = this.mainCamera.node;
        const gameplayPosition = cameraNode.position.clone();
        const bossPosition = this.boss.boss.worldPosition;
        cameraNode.setPosition(bossPosition.x, bossPosition.y, gameplayPosition.z);
        this.mainCamera.orthoHeight = this.introOrthoHeight;
        this.boss.playIntro();
        await waitSeconds(this, 0.75);

        await Promise.all([
            new Promise<void>((resolve) => tween(cameraNode)
                .to(this.introMoveDuration, { position: gameplayPosition }, { easing: 'quadOut' })
                .call(resolve)
                .start()),
            new Promise<void>((resolve) => tween(this.mainCamera!)
                .to(this.introMoveDuration, { orthoHeight: this.gameplayOrthoHeight }, { easing: 'quadOut' })
                .call(resolve)
                .start()),
        ]);
        this.finishIntro();
    }

    private finishIntro(): void {
        this.ui?.showBossHealth();
        this.rack?.showUnlock(1);
        this.ui?.showUnlockHint(1);
        this.state = FlowState.WaitUnlock1;
    }

    private unlockStation(station: 1 | 2): void {
        if (this.money < this.stationCost || !this.rack) return;
        this.money -= this.stationCost;
        this.ui?.setMoney(this.money);
        this.rack.unlockStation(station);
        this.ui?.hideUnlockHint(station);
        this.state = station === 1 ? FlowState.Running1 : FlowState.Running2;
        this.queue?.setRunning(true);
    }

    private onOrderComplete(total: number): void {
        this.completedOrders = total;
        this.money += this.customerReward;
        this.ui?.setMoney(this.money);

        if (total >= this.ctaAfterOrders && this.rack?.isUnlocked(2)) {
            this.state = FlowState.Cta;
            this.queue?.stopQueue();
            this.ui?.showCta();
            return;
        }

        if (total >= this.station2AfterOrders && !this.rack?.isUnlocked(2)) {
            this.state = FlowState.WaitUnlock2;
            this.queue?.setRunning(false);
            this.rack?.showUnlock(2);
            this.ui?.showUnlockHint(2);
        }
    }

    private onPointerDown(event: EventTouch | EventMouse): void {
        if (this.state === FlowState.Cta) {
            PlayableSDK.openStore();
            return;
        }
        const station = this.state === FlowState.WaitUnlock1 ? 1
            : this.state === FlowState.WaitUnlock2 ? 2
                : 0;
        if (!station || !this.rack) return;

        if (this.unlockOnFirstTap) {
            this.unlockStation(station as 1 | 2);
            return;
        }

        const unlock = this.rack.getUnlockNode(station as 1 | 2);
        if (!unlock || !this.mainCamera) {
            this.unlockStation(station as 1 | 2);
            return;
        }

        const point = event.getUILocation(new Vec2());
        this.mainCamera.worldToScreen(unlock.worldPosition, this.screenPoint);
        const dx = point.x - this.screenPoint.x;
        const dy = point.y - this.screenPoint.y;
        if (dx * dx + dy * dy <= this.unlockTapRadius * this.unlockTapRadius) {
            this.unlockStation(station as 1 | 2);
        } else {
            // Also allow tap anywhere on screen when unlock hint is visible
            this.unlockStation(station as 1 | 2);
        }
    }
}

