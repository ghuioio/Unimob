import {
    _decorator,
    Camera,
    Canvas,
    Color,
    Component,
    easing,
    Graphics,
    Label,
    LabelOutline,
    Layers,
    Node,
    profiler,
    ResolutionPolicy,
    Sprite,
    tween,
    UITransform,
    v3,
    Vec3,
    view,
} from 'cc';
import { PlayableSDK } from './PlayableSDK';

const { ccclass, property } = _decorator;

const DESIGN_WIDTH = 468;
const DESIGN_HEIGHT = 833;
const UI_LAYER = Layers.BitMask.UI_2D;

enum FlowState {
    INTRO,
    WAIT_UNLOCK_1,
    RUNNING_1,
    WAIT_UNLOCK_2,
    RUNNING_2,
    WAIT_CTA,
}

interface CustomerUnit {
    node: Node;
    graphics: Graphics;
    bubble: Node;
    bubbleLabel: Label;
    slot: number;
    weapon: number;
    hp: number;
    soldier: boolean;
    alive: boolean;
    battleSlot: number;
}

interface ChefUnit {
    node: Node;
    busy: boolean;
    home: Vec3;
}

interface ProgressBar {
    root: Node;
    fill: Node;
}

@ccclass('PlayableGameController')
export class PlayableGameController extends Component {
    @property({ tooltip: 'Coins available when the playable starts.' })
    startingCoins = 50;

    @property({ tooltip: 'Cost of each station unlock.' })
    stationCost = 50;

    @property({ tooltip: 'Coins awarded for every completed customer.' })
    customerReward = 25;

    @property({ tooltip: 'Completed customers required before station 2 appears.' })
    station2AfterOrders = 2;

    @property({ tooltip: 'Completed customers required before the CTA appears.' })
    ctaAfterOrders = 5;

    @property({ tooltip: 'Seconds between customer spawn attempts.' })
    spawnInterval = 1.35;

    @property({ tooltip: 'Seconds used by the order progress step.' })
    orderDuration = 1.05;

    @property({ tooltip: 'Seconds used by the manufacturing progress step.' })
    manufacturingDuration = 1.25;

    @property({ tooltip: 'Uncheck after adding your own Map, Boss, Station, and Chef visuals under the serialized hierarchy.' })
    generateWorldPlaceholderArt = true;

    private state = FlowState.INTRO;
    private money = 0;
    private completedOrders = 0;
    private bossHp = 100;
    private station2Unlocked = false;
    private built = false;

    private canvasNode!: Node;
    private world!: Node;
    private mapRoot!: Node;
    private stationsRoot!: Node;
    private chefsRoot!: Node;
    private customersRoot!: Node;
    private effectsRoot!: Node;
    private pointsRoot!: Node;
    private inputLayer!: Node;

    private boss!: Node;
    private bossGraphics: Graphics | null = null;
    private bossHpBar!: ProgressBar;
    private moneyLabel!: Label;
    private coinNode!: Node;
    private station1!: Node;
    private station2!: Node;
    private box1!: Node;
    private box2!: Node;
    private cta!: Node;
    private hint1!: Node;
    private hint2!: Node;
    private bossFinalPosition = v3(0, 205, 0);
    private spawnPosition = v3(0, -390, 0);

    private chefs: ChefUnit[] = [];
    private queue: Array<CustomerUnit | null> = [null, null, null, null];
    private queueBusy = [false, false, false, false];
    private battle: Array<CustomerUnit | null> = [null, null, null, null, null, null];
    private orderBars: ProgressBar[] = [];
    private machineBars: ProgressBar[] = [];
    private soldierHpBars: ProgressBar[] = [];

    private readonly queuePositions = [
        v3(-126, -91, 0),
        v3(-42, -91, 0),
        v3(42, -91, 0),
        v3(126, -91, 0),
    ];
    private readonly servicePositions = [
        v3(-126, -48, 0),
        v3(-42, -48, 0),
        v3(42, -48, 0),
        v3(126, -48, 0),
    ];
    private readonly battlePositions = [
        v3(-120, 88, 0),
        v3(-72, 105, 0),
        v3(-24, 91, 0),
        v3(24, 91, 0),
        v3(72, 105, 0),
        v3(120, 88, 0),
    ];
    private readonly machinePositions = [v3(-145, -258, 0), v3(145, -258, 0)];
    private readonly chefHomePositions = [v3(-55, -12, 0), v3(55, -12, 0)];
    private readonly machine1ChefPositions = [v3(-158, -230, 0), v3(-132, -230, 0)];
    private readonly machine2ChefPositions = [v3(132, -230, 0), v3(158, -230, 0)];

    onLoad(): void {
        if (this.built) return;
        this.built = true;
        profiler.hideStats();
        view.setDesignResolutionSize(DESIGN_WIDTH, DESIGN_HEIGHT, ResolutionPolicy.SHOW_ALL);
        this.money = this.startingCoins;
        this.buildScene();
    }

    start(): void {
        PlayableSDK.gameReady();
        this.playIntro();
        this.schedule(this.spawnCustomer, this.spawnInterval);
        this.schedule(this.tryAssignOrders, 0.18);
        this.schedule(this.bossAttack, 3);
    }

    onDestroy(): void {
        this.inputLayer?.off(Node.EventType.TOUCH_END, this.onTap, this);
    }

    private buildScene(): void {
        const scene = this.node.scene!;

        const cameraNode = this.ensureNode('Main Camera', scene, v3(0, 0, 1000));
        cameraNode.setPosition(0, 0, 1000);
        const camera = cameraNode.getComponent(Camera) ?? cameraNode.addComponent(Camera);
        camera.projection = Camera.ProjectionType.ORTHO;
        camera.orthoHeight = DESIGN_HEIGHT * 0.5;
        camera.near = 1;
        camera.far = 2000;
        camera.clearFlags = Camera.ClearFlag.SOLID_COLOR;
        camera.clearColor = new Color(38, 79, 73, 255);
        camera.visibility = UI_LAYER;
        camera.priority = 1;

        this.canvasNode = this.ensureNode('Canvas', scene);
        const canvasTransform = this.canvasNode.getComponent(UITransform) ?? this.canvasNode.addComponent(UITransform);
        canvasTransform.setContentSize(DESIGN_WIDTH, DESIGN_HEIGHT);
        const canvas = this.canvasNode.getComponent(Canvas) ?? this.canvasNode.addComponent(Canvas);
        canvas.cameraComponent = camera;
        canvas.alignCanvasWithScreen = true;

        this.world = this.ensureNode('World', scene);
        if (this.world.parent !== this.canvasNode) {
            this.world.parent = this.canvasNode;
        }
        this.world.setPosition(0, 0, 0);
        const worldTransform = this.world.getComponent(UITransform) ?? this.world.addComponent(UITransform);
        worldTransform.setContentSize(DESIGN_WIDTH, DESIGN_HEIGHT);
        const worldCanvas = this.world.getComponent(Canvas);
        if (worldCanvas) {
            worldCanvas.destroy();
        }

        this.mapRoot = this.ensureNode('Map', this.world);
        this.stationsRoot = this.ensureNode('Stations', this.world);
        this.chefsRoot = this.ensureNode('Chefs', this.world);
        this.customersRoot = this.ensureNode('Customers', this.world);
        this.pointsRoot = this.ensureNode('Points', this.world);
        this.effectsRoot = this.ensureNode('Effects', this.world);
        this.ensureNode('AudioRoot', scene);

        if (this.generateWorldPlaceholderArt) this.drawEnvironment();
        this.buildPoints();
        this.buildBoss();
        this.buildStations();
        this.buildChefs();
        this.buildUi();
        this.buildInput();
    }

    private drawEnvironment(): void {
        const editorPreview = this.mapRoot.getChildByName('EditorPreview');
        if (editorPreview) editorPreview.active = false;

        this.drawShape('ForestBackground', this.mapRoot, v3(), (g) => {
            g.fillColor = new Color(38, 85, 78, 255);
            g.rect(-234, -416.5, 468, 833);
            g.fill();

            g.fillColor = new Color(149, 140, 128, 255);
            g.moveTo(-234, -190);
            g.lineTo(234, -190);
            g.lineTo(234, 55);
            g.bezierCurveTo(120, 75, -100, 45, -234, 62);
            g.close();
            g.fill();

            g.fillColor = new Color(180, 169, 153, 255);
            g.moveTo(-234, -190);
            g.lineTo(234, -190);
            g.lineTo(234, -140);
            g.bezierCurveTo(80, -125, -80, -150, -234, -132);
            g.close();
            g.fill();
        });

        this.drawTree(-195, 270, 1.05);
        this.drawTree(184, 248, 1.2);
        this.drawTree(-215, -285, 1.15);
        this.drawTree(210, -300, 1.05);
        this.drawTree(170, 360, 0.82);
        this.drawLog(-168, 172, 0.85);
        this.drawLog(165, 210, 1.05);
        this.drawLog(-185, -25, 1.05);
        this.drawRock(-135, 315, 0.9);
        this.drawRock(165, 18, 0.75);
        this.drawCampfire();
        this.drawCounter();
        this.drawTent();
    }

    private drawTree(x: number, y: number, scale: number): void {
        const node = this.drawShape('Tree', this.mapRoot, v3(x, y), (g) => {
            g.fillColor = new Color(81, 42, 39, 255);
            g.roundRect(-14, -52, 28, 68, 8);
            g.fill();
            g.fillColor = new Color(25, 68, 62, 255);
            g.circle(-20, 22, 34);
            g.circle(18, 28, 38);
            g.circle(0, 54, 42);
            g.fill();
            g.fillColor = new Color(31, 87, 77, 255);
            g.circle(-10, 45, 27);
            g.fill();
        });
        node.setScale(scale, scale, 1);
    }

    private drawLog(x: number, y: number, scale: number): void {
        const node = this.drawShape('Log', this.mapRoot, v3(x, y), (g) => {
            g.fillColor = new Color(93, 42, 37, 255);
            g.roundRect(-42, -13, 84, 26, 8);
            g.fill();
            g.fillColor = new Color(126, 69, 57, 255);
            g.circle(-38, 0, 12);
            g.fill();
            g.strokeColor = new Color(79, 41, 35, 255);
            g.lineWidth = 3;
            g.circle(-38, 0, 6);
            g.stroke();
        });
        node.angle = x > 0 ? -14 : 5;
        node.setScale(scale, scale, 1);
    }

    private drawRock(x: number, y: number, scale: number): void {
        const node = this.drawShape('Rock', this.mapRoot, v3(x, y), (g) => {
            g.fillColor = new Color(77, 132, 163, 255);
            g.moveTo(-42, -15);
            g.lineTo(-24, 18);
            g.lineTo(15, 28);
            g.lineTo(43, 4);
            g.lineTo(28, -21);
            g.lineTo(-20, -25);
            g.close();
            g.fill();
            g.strokeColor = new Color(101, 166, 204, 255);
            g.lineWidth = 4;
            g.moveTo(-24, 15);
            g.lineTo(13, 20);
            g.lineTo(31, 5);
            g.stroke();
        });
        node.setScale(scale, scale, 1);
    }

    private drawCampfire(): void {
        const fire = this.drawShape('Campfire', this.mapRoot, v3(0, -295), (g) => {
            g.strokeColor = new Color(94, 49, 39, 255);
            g.lineWidth = 8;
            g.moveTo(-18, -7);
            g.lineTo(18, 7);
            g.moveTo(-18, 7);
            g.lineTo(18, -7);
            g.stroke();
            g.fillColor = new Color(255, 91, 47, 255);
            g.moveTo(-15, 0);
            g.bezierCurveTo(-19, 22, -4, 37, 0, 50);
            g.bezierCurveTo(8, 30, 20, 20, 14, 0);
            g.close();
            g.fill();
            g.fillColor = new Color(255, 204, 63, 255);
            g.moveTo(-7, 1);
            g.bezierCurveTo(-6, 15, 2, 22, 3, 31);
            g.bezierCurveTo(13, 17, 11, 7, 7, 1);
            g.close();
            g.fill();
        });
        tween(fire)
            .repeatForever(
                tween()
                    .to(0.42, { scale: v3(1.07, 0.92, 1) })
                    .to(0.42, { scale: v3(0.94, 1.06, 1) }),
            )
            .start();
    }

    private drawCounter(): void {
        this.drawShape('ServiceCounter', this.mapRoot, v3(0, -43), (g) => {
            g.fillColor = new Color(80, 36, 31, 255);
            g.roundRect(-205, -14, 410, 28, 5);
            g.fill();
            g.fillColor = new Color(118, 53, 43, 255);
            g.roundRect(-202, 3, 404, 10, 4);
            g.fill();
            g.fillColor = new Color(45, 29, 26, 255);
            for (let x = -190; x <= 190; x += 38) {
                g.rect(x, -18, 5, 31);
            }
            g.fill();
        });
    }

    private drawTent(): void {
        this.drawShape('Tent', this.mapRoot, v3(188, -310), (g) => {
            g.fillColor = new Color(73, 139, 119, 255);
            g.moveTo(-55, -58);
            g.lineTo(8, 58);
            g.lineTo(70, -58);
            g.close();
            g.fill();
            g.strokeColor = new Color(103, 171, 146, 255);
            g.lineWidth = 4;
            g.moveTo(8, 58);
            g.lineTo(8, -58);
            g.stroke();
        });
    }

    private buildBoss(): void {
        this.boss = this.ensureNode('Boss', this.world, this.bossFinalPosition);
        this.bossFinalPosition.set(this.boss.position);
        if (this.generateWorldPlaceholderArt) {
            this.hideSerializedPreview(this.boss);
            this.boss.getComponent(UITransform) ?? this.boss.addComponent(UITransform);
            this.bossGraphics = this.boss.getComponent(Graphics) ?? this.boss.addComponent(Graphics);
            this.redrawBoss();
        }

        this.ensureNode('BossShootPoint', this.boss, v3(0, -32));
        this.boss.setScale(1.5, 1.5, 1);

        tween(this.boss)
            .repeatForever(
                tween()
                    .by(0.75, { position: v3(0, 4, 0) }, { easing: easing.sineInOut })
                    .by(0.75, { position: v3(0, -4, 0) }, { easing: easing.sineInOut }),
            )
            .start();
    }

    private redrawBoss(hit = false): void {
        const g = this.bossGraphics;
        if (!g) return;
        g.clear();
        const purple = hit ? new Color(255, 106, 161, 255) : new Color(96, 52, 150, 255);
        const blue = new Color(41, 208, 255, 255);
        const dark = new Color(45, 36, 81, 255);

        g.strokeColor = dark;
        g.lineWidth = 10;
        for (const side of [-1, 1]) {
            g.moveTo(side * 28, -4);
            g.lineTo(side * 58, -25);
            g.lineTo(side * 79, -22);
            g.moveTo(side * 32, 8);
            g.lineTo(side * 67, 0);
            g.lineTo(side * 84, 12);
            g.moveTo(side * 25, 18);
            g.lineTo(side * 54, 25);
            g.lineTo(side * 70, 45);
        }
        g.stroke();
        g.strokeColor = blue;
        g.lineWidth = 6;
        g.moveTo(-84, -22);
        g.lineTo(-70, -33);
        g.moveTo(84, -22);
        g.lineTo(70, -33);
        g.moveTo(-84, 12);
        g.lineTo(-74, 27);
        g.moveTo(84, 12);
        g.lineTo(74, 27);
        g.stroke();

        g.fillColor = purple;
        g.roundRect(-38, -36, 76, 76, 25);
        g.fill();
        g.fillColor = new Color(43, 30, 94, 255);
        g.roundRect(-29, 6, 58, 26, 12);
        g.fill();
        g.fillColor = blue;
        g.roundRect(-22, 13, 44, 8, 4);
        g.fill();

        g.strokeColor = dark;
        g.lineWidth = 19;
        g.moveTo(8, 39);
        g.bezierCurveTo(28, 63, 28, 83, 3, 95);
        g.stroke();
        g.strokeColor = blue;
        g.lineWidth = 9;
        g.moveTo(8, 39);
        g.bezierCurveTo(28, 63, 28, 83, 3, 95);
        g.stroke();
        g.fillColor = new Color(255, 139, 45, 255);
        g.roundRect(-7, 88, 22, 28, 7);
        g.fill();
    }

    private buildStations(): void {
        this.station1 = this.createStation('Station1', this.machinePositions[0], 1);
        this.station2 = this.createStation('Station2', this.machinePositions[1], 2);
        this.machinePositions[0].set(this.station1.position);
        this.machinePositions[1].set(this.station2.position);
        this.station1.active = false;
        this.station2.active = false;

        this.box1 = this.createUnlockBox('Box1', this.machinePositions[0]);
        this.box2 = this.createUnlockBox('Box2', this.machinePositions[1]);
        this.box2.active = false;
        this.createUnlockBox('Box3', v3(0, -335, 0)).active = false;

        this.machineBars.push(this.createProgressBar('Machine1Progress', this.canvasNode, -145, -204, 86, 9));
        this.machineBars.push(this.createProgressBar('Machine2Progress', this.canvasNode, 145, -204, 86, 9));
        for (const bar of this.machineBars) bar.root.active = false;
    }

    private createStation(name: string, position: Vec3, weapon: number): Node {
        const node = this.ensureNode(name, this.stationsRoot, position);
        if (!this.generateWorldPlaceholderArt) return node;
        this.hideSerializedPreview(node);
        node.getComponent(UITransform) ?? node.addComponent(UITransform);
        const g = node.getComponent(Graphics) ?? node.addComponent(Graphics);
        g.clear();
        g.fillColor = new Color(38, 49, 55, 255);
        g.roundRect(-45, -31, 90, 62, 8);
        g.fill();
        g.fillColor = weapon === 1
            ? new Color(254, 193, 51, 255)
            : new Color(59, 200, 244, 255);
        g.roundRect(-36, -20, 72, 37, 6);
        g.fill();
        g.fillColor = new Color(212, 230, 222, 255);
        for (let x = -27; x <= 27; x += 18) {
            g.circle(x, 22, 6);
        }
        g.fill();
        g.strokeColor = new Color(244, 244, 230, 255);
        g.lineWidth = 5;
        if (weapon === 1) {
            g.moveTo(-22, -1);
            g.lineTo(23, 7);
            g.moveTo(11, 5);
            g.lineTo(27, -7);
        } else {
            g.moveTo(-23, 8);
            g.lineTo(23, -5);
            g.moveTo(-6, 3);
            g.lineTo(12, -16);
        }
        g.stroke();
        return node;
    }

    private createUnlockBox(name: string, position: Vec3): Node {
        const node = this.ensureNode(name, this.stationsRoot, position);
        if (!this.generateWorldPlaceholderArt) return node;
        this.hideSerializedPreview(node);
        this.drawShape('Platform', node, v3(), (g) => {
            g.fillColor = new Color(253, 183, 38, 255);
            g.roundRect(-49, -34, 98, 68, 12);
            g.fill();
            g.strokeColor = new Color(255, 230, 91, 255);
            g.lineWidth = 5;
            g.roundRect(-45, -30, 90, 60, 10);
            g.stroke();
        });
        this.createLabel('Cost', node, `COIN ${this.stationCost}`, 19, new Color(255, 255, 255, 255), 92, 34, v3(0, 5));
        const tap = this.createLabel('Tap', node, 'TAP', 14, new Color(75, 40, 20, 255), 80, 24, v3(0, -19));
        tap.node.setScale(0.92, 0.92, 1);
        tween(node)
            .repeatForever(
                tween()
                    .to(0.48, { scale: v3(1.05, 1.05, 1) }, { easing: easing.sineInOut })
                    .to(0.48, { scale: v3(0.98, 0.98, 1) }, { easing: easing.sineInOut }),
            )
            .start();
        return node;
    }

    private buildChefs(): void {
        for (let i = 0; i < 2; i++) {
            const chefNode = this.ensureNode(`Chef${i}`, this.chefsRoot, v3(i === 0 ? -55 : 55, -12, 0));
            if (this.generateWorldPlaceholderArt) {
                this.hideSerializedPreview(chefNode);
                chefNode.getComponent(UITransform) ?? chefNode.addComponent(UITransform);
                const g = chefNode.getComponent(Graphics) ?? chefNode.addComponent(Graphics);
                g.clear();
                this.drawChef(g);
            }
            this.chefs.push({ node: chefNode, busy: false, home: this.chefHomePositions[i].clone() });
        }
    }

    private drawChef(g: Graphics): void {
        g.fillColor = new Color(35, 37, 45, 255);
        g.roundRect(-12, -21, 24, 32, 7);
        g.fill();
        g.fillColor = new Color(240, 182, 132, 255);
        g.circle(0, 18, 13);
        g.fill();
        g.fillColor = new Color(237, 112, 42, 255);
        g.moveTo(-13, 20);
        g.lineTo(-7, 34);
        g.lineTo(0, 24);
        g.lineTo(7, 34);
        g.lineTo(13, 20);
        g.close();
        g.fill();
        g.strokeColor = new Color(246, 245, 225, 255);
        g.lineWidth = 4;
        g.moveTo(-6, 8);
        g.lineTo(0, -1);
        g.lineTo(7, 8);
        g.stroke();
    }

    private buildPoints(): void {
        const spawn = this.createPoint('SpawnPoint', this.pointsRoot, this.spawnPosition);
        this.spawnPosition.set(spawn.position);
        const queueRoot = this.ensureNode('QueuePoints', this.pointsRoot);
        const serviceRoot = this.ensureNode('ServicePoints', this.pointsRoot);
        const homeRoot = this.ensureNode('ChefHomePoints', this.pointsRoot);
        const machine1Root = this.ensureNode('Machine1Points', this.pointsRoot);
        const machine2Root = this.ensureNode('Machine2Points', this.pointsRoot);
        const battleRoot = this.ensureNode('BattlePoints', this.pointsRoot);

        for (let i = 0; i < 4; i++) {
            const queue = this.createPoint(`Queue${i}`, queueRoot, this.queuePositions[i]);
            const service = this.createPoint(`Service${i}`, serviceRoot, this.servicePositions[i]);
            this.queuePositions[i].set(queue.position);
            this.servicePositions[i].set(service.position);
        }
        for (let i = 0; i < 2; i++) {
            const home = this.createPoint(`ChefHome${i}`, homeRoot, this.chefHomePositions[i]);
            const machine1 = this.createPoint(`Machine1Chef${i}`, machine1Root, this.machine1ChefPositions[i]);
            const machine2 = this.createPoint(`Machine2Chef${i}`, machine2Root, this.machine2ChefPositions[i]);
            this.chefHomePositions[i].set(home.position);
            this.machine1ChefPositions[i].set(machine1.position);
            this.machine2ChefPositions[i].set(machine2.position);
        }
        for (let i = 0; i < 6; i++) {
            const battle = this.createPoint(`Battle${i}`, battleRoot, this.battlePositions[i]);
            this.battlePositions[i].set(battle.position);
        }
        this.createPoint('CameraFinalPoint', this.pointsRoot, v3(0, 0));
    }

    private buildUi(): void {
        const ui = this.canvasNode;

        const moneyRoot = this.ensureNode('Money', ui, v3(178, 365));
        this.drawShape('MoneyPlate', moneyRoot, v3(), (g) => {
            g.fillColor = new Color(23, 42, 43, 210);
            g.roundRect(-63, -25, 126, 50, 24);
            g.fill();
            g.strokeColor = new Color(63, 105, 95, 255);
            g.lineWidth = 3;
            g.roundRect(-63, -25, 126, 50, 24);
            g.stroke();
        });
        this.coinNode = this.drawShape('CoinIcon', moneyRoot, v3(-39, 0), (g) => {
            g.fillColor = new Color(255, 183, 18, 255);
            g.circle(0, 0, 20);
            g.fill();
            g.strokeColor = new Color(255, 224, 65, 255);
            g.lineWidth = 5;
            g.circle(0, 0, 15);
            g.stroke();
            g.strokeColor = new Color(221, 113, 10, 255);
            g.lineWidth = 3;
            g.moveTo(0, -10);
            g.lineTo(0, 10);
            g.stroke();
        });
        this.moneyLabel = this.createLabel(
            'MoneyLabel',
            moneyRoot,
            '50',
            31,
            Color.WHITE,
            68,
            44,
            v3(19, 0),
        );

        this.bossHpBar = this.createProgressBar('BossHP', ui, 0, 127, 132, 12, new Color(228, 51, 55, 255));
        this.bossHpBar.root.active = false;
        this.createLabel('BossLabel', this.bossHpBar.root, 'BOSS', 12, Color.WHITE, 60, 18, v3(0, 18));

        const orderProgressRoot = this.ensureNode('OrderProgress', ui);
        for (let i = 0; i < 4; i++) {
            const bar = this.createProgressBar(
                `Order${i}`,
                orderProgressRoot,
                this.queuePositions[i].x,
                -116,
                58,
                7,
                new Color(254, 195, 47, 255),
            );
            bar.root.active = false;
            this.orderBars.push(bar);
        }

        const soldierHpRoot = this.ensureNode('SoldierHP', ui);
        for (let i = 0; i < 6; i++) {
            const p = this.battlePositions[i];
            const bar = this.createProgressBar(
                `SoldierHP${i}`,
                soldierHpRoot,
                p.x,
                p.y + 30,
                42,
                6,
                new Color(95, 229, 101, 255),
            );
            bar.root.active = false;
            this.soldierHpBars.push(bar);
        }

        this.hint1 = this.createHint('Hint1', ui, 'TAP TO BUILD', v3(-145, -345));
        this.hint2 = this.createHint('Hint2', ui, 'TAP TO UNLOCK', v3(145, -345));
        this.hint1.active = false;
        this.hint2.active = false;

        this.cta = this.ensureNode('Hint3', ui, v3(0, -318));
        this.drawShape('CtaGlow', this.cta, v3(), (g) => {
            g.fillColor = new Color(255, 190, 35, 255);
            g.roundRect(-178, -48, 356, 96, 25);
            g.fill();
            g.strokeColor = new Color(255, 239, 111, 255);
            g.lineWidth = 6;
            g.roundRect(-172, -42, 344, 84, 22);
            g.stroke();
        });
        this.createLabel('CtaText', this.cta, 'PLAY NOW', 37, Color.WHITE, 330, 58, v3(0, 8));
        this.createLabel(
            'CtaSubtext',
            this.cta,
            'BUILD YOUR ARMY!',
            14,
            new Color(103, 56, 16, 255),
            260,
            25,
            v3(0, -27),
        );
        this.cta.active = false;
    }

    private buildInput(): void {
        this.inputLayer = this.ensureNode('InputLayer', this.canvasNode);
        const transform = this.inputLayer.getComponent(UITransform) ?? this.inputLayer.addComponent(UITransform);
        transform.setContentSize(DESIGN_WIDTH, DESIGN_HEIGHT);
        this.inputLayer.on(Node.EventType.TOUCH_END, this.onTap, this);
    }

    private playIntro(): void {
        this.boss.setPosition(0, 42);
        this.boss.setScale(2.5, 2.5, 1);
        this.world.setScale(1.25, 1.25, 1);
        this.world.setPosition(0, -50);

        this.scheduleOnce(() => {
            this.bossPulse();
            tween(this.world)
                .to(1.05, { scale: v3(1, 1, 1), position: v3(0, 0, 0) }, { easing: easing.quadOut })
                .start();
            tween(this.boss)
                .to(1.05, { position: this.bossFinalPosition.clone(), scale: v3(1, 1, 1) }, { easing: easing.quadOut })
                .call(() => {
                    this.bossHpBar.root.active = true;
                    this.hint1.active = true;
                    this.state = FlowState.WAIT_UNLOCK_1;
                })
                .start();
        }, 0.7);
    }

    private onTap(): void {
        if (this.state === FlowState.INTRO) return;
        this.playTone(520, 0.06);

        if (this.state === FlowState.WAIT_UNLOCK_1) {
            if (this.money < this.stationCost) return;
            this.money -= this.stationCost;
            this.updateMoney();
            this.box1.active = false;
            this.station1.active = true;
            this.hint1.active = false;
            this.state = FlowState.RUNNING_1;
            this.unlockBurst(this.station1.position);
            this.spawnCustomer();
            this.scheduleOnce(this.spawnCustomer, 0.45);
        } else if (this.state === FlowState.WAIT_UNLOCK_2) {
            if (this.money < this.stationCost) return;
            this.money -= this.stationCost;
            this.updateMoney();
            this.box2.active = false;
            this.station2.active = true;
            this.hint2.active = false;
            this.station2Unlocked = true;
            this.state = FlowState.RUNNING_2;
            this.unlockBurst(this.station2.position);
        } else if (this.state === FlowState.WAIT_CTA) {
            PlayableSDK.openStore();
        }
    }

    private spawnCustomer = (): void => {
        if (this.state !== FlowState.RUNNING_1 && this.state !== FlowState.RUNNING_2) return;
        const slot = this.queue.findIndex((item) => item === null);
        if (slot < 0) return;

        const node = this.createNode(`Customer${Date.now()}_${slot}`, this.customersRoot);
        node.setPosition(this.spawnPosition);
        const graphics = node.addComponent(Graphics);
        this.drawCustomer(graphics, false, 1);

        const bubble = this.createNode('Mind', node);
        bubble.setPosition(0, 48);
        this.drawShape('Bubble', bubble, v3(), (g) => {
            g.fillColor = new Color(250, 246, 224, 255);
            g.circle(0, 0, 20);
            g.fill();
            g.fillColor = new Color(250, 246, 224, 255);
            g.moveTo(-7, -15);
            g.lineTo(-2, -28);
            g.lineTo(5, -16);
            g.close();
            g.fill();
        });
        const bubbleLabel = this.createLabel('WeaponIcon', bubble, '?', 23, new Color(50, 50, 50, 255), 36, 36, v3());
        bubble.active = false;

        const unit: CustomerUnit = {
            node,
            graphics,
            bubble,
            bubbleLabel,
            slot,
            weapon: 1,
            hp: 3,
            soldier: false,
            alive: true,
            battleSlot: -1,
        };
        this.queue[slot] = unit;

        node.setScale(0.88, 0.88, 1);
        void this.moveNode(node, this.queuePositions[slot], 0.85).then(() => this.pop(node));
    };

    private tryAssignOrders = (): void => {
        if (this.state !== FlowState.RUNNING_1 && this.state !== FlowState.RUNNING_2) return;
        for (let chefIndex = 0; chefIndex < this.chefs.length; chefIndex++) {
            const chef = this.chefs[chefIndex];
            if (chef.busy) continue;
            const queueIndex = this.queue.findIndex((unit, index) => unit !== null && !this.queueBusy[index]);
            if (queueIndex < 0) return;
            chef.busy = true;
            this.queueBusy[queueIndex] = true;
            void this.processOrder(chefIndex, queueIndex);
        }
    };

    private async processOrder(chefIndex: number, queueIndex: number): Promise<void> {
        const chef = this.chefs[chefIndex];
        const unit = this.queue[queueIndex];
        if (!unit || !unit.alive) {
            chef.busy = false;
            this.queueBusy[queueIndex] = false;
            return;
        }

        await this.moveNode(chef.node, this.servicePositions[queueIndex], 0.45);
        unit.bubble.active = true;
        unit.bubbleLabel.string = '…';
        await this.playProgress(this.orderBars[queueIndex], this.orderDuration);

        unit.weapon = this.station2Unlocked && Math.random() > 0.45 ? 2 : 1;
        unit.bubbleLabel.string = unit.weapon === 1 ? '🔫' : '🚀';
        this.playTone(680, 0.08);

        const stationIndex = unit.weapon - 1;
        const machineTarget = unit.weapon === 1
            ? this.machine1ChefPositions[chefIndex]
            : this.machine2ChefPositions[chefIndex];
        await this.moveNode(chef.node, machineTarget, 0.65);
        await this.playProgress(this.machineBars[stationIndex], this.manufacturingDuration);
        this.playTone(unit.weapon === 1 ? 760 : 420, 0.1);

        await this.moveNode(chef.node, this.servicePositions[queueIndex], 0.65);
        unit.bubble.active = false;
        unit.soldier = true;
        this.drawCustomer(unit.graphics, true, unit.weapon);
        this.transformBurst(unit.node.position);
        this.queue[queueIndex] = null;
        this.queueBusy[queueIndex] = false;
        this.completedOrders++;
        this.money += this.customerReward;
        this.updateMoney();
        this.coinBurst(unit.node.position);
        void this.sendToBattle(unit);

        await this.moveNode(chef.node, chef.home, 0.55);
        chef.busy = false;
        this.checkMilestones();
    }

    private async sendToBattle(unit: CustomerUnit): Promise<void> {
        const slot = this.battle.findIndex((item) => item === null);
        if (slot < 0) {
            unit.node.destroy();
            return;
        }
        unit.battleSlot = slot;
        unit.hp = 3;
        this.battle[slot] = unit;
        await this.moveNode(unit.node, this.battlePositions[slot], 0.82);
        if (!unit.alive) return;
        this.setProgress(this.soldierHpBars[slot], 1);
        this.soldierHpBars[slot].root.active = true;
        this.startSoldierAttack(unit);
    }

    private startSoldierAttack(unit: CustomerUnit): void {
        const shoot = (): void => {
            if (!unit.alive || unit.hp <= 0 || this.state === FlowState.WAIT_CTA) return;
            this.fireShot(unit);
            const delay = unit.weapon === 1 ? 1.5 : 1.1;
            this.scheduleOnce(shoot, delay);
        };
        this.scheduleOnce(shoot, 0.4 + Math.random() * 0.35);
    }

    private fireShot(unit: CustomerUnit): void {
        if (!unit.alive) return;
        const start = unit.node.position.clone().add3f(0, 18, 0);
        const bullet = this.drawShape('Bullet', this.effectsRoot, start, (g) => {
            g.fillColor = unit.weapon === 1
                ? new Color(255, 224, 78, 255)
                : new Color(65, 222, 255, 255);
            if (unit.weapon === 1) {
                g.circle(0, 0, 5);
            } else {
                g.moveTo(-6, -8);
                g.lineTo(7, 0);
                g.lineTo(-6, 8);
                g.close();
            }
            g.fill();
        });
        tween(unit.node)
            .by(0.07, { position: v3(0, -3, 0) })
            .by(0.1, { position: v3(0, 3, 0) })
            .start();
        tween(bullet)
            .to(0.28, { position: v3(0, 190, 0), scale: v3(0.5, 0.5, 1) })
            .call(() => {
                bullet.destroy();
                this.bossHp = Math.max(0, this.bossHp - (unit.weapon === 1 ? 2 : 1.5));
                this.setProgress(this.bossHpBar, this.bossHp / 100);
                this.redrawBoss(true);
                this.scheduleOnce(() => this.redrawBoss(false), 0.07);
            })
            .start();
        this.playTone(unit.weapon === 1 ? 310 : 180, 0.035);
    }

    private bossAttack = (): void => {
        if (this.state === FlowState.INTRO || this.state === FlowState.WAIT_UNLOCK_1 || this.state === FlowState.WAIT_CTA) {
            return;
        }
        const targets = this.battle.filter((unit) => unit?.alive && unit.hp > 0) as CustomerUnit[];
        if (targets.length === 0) return;
        const target = targets[Math.floor(Math.random() * targets.length)];
        const rocket = this.drawShape('BossRocket', this.effectsRoot, v3(0, 188), (g) => {
            g.fillColor = new Color(255, 89, 52, 255);
            g.moveTo(0, -10);
            g.lineTo(8, 8);
            g.lineTo(0, 5);
            g.lineTo(-8, 8);
            g.close();
            g.fill();
        });
        this.bossPulse();
        tween(rocket)
            .to(0.48, { position: target.node.position.clone() }, { easing: easing.quadIn })
            .call(() => {
                rocket.destroy();
                if (!target.alive) return;
                target.hp--;
                this.setProgress(this.soldierHpBars[target.battleSlot], target.hp / 3);
                this.hitBurst(target.node.position);
                if (target.hp <= 0) this.killSoldier(target);
            })
            .start();
    };

    private killSoldier(unit: CustomerUnit): void {
        unit.alive = false;
        const index = unit.battleSlot;
        if (index >= 0) {
            this.battle[index] = null;
            this.soldierHpBars[index].root.active = false;
        }
        tween(unit.node)
            .to(0.25, { scale: v3(0, 0, 1), angle: 90 })
            .call(() => unit.node.destroy())
            .start();
    }

    private checkMilestones(): void {
        if (this.completedOrders >= this.station2AfterOrders && !this.station2Unlocked && this.state === FlowState.RUNNING_1) {
            this.state = FlowState.WAIT_UNLOCK_2;
            this.box2.active = true;
            this.hint2.active = true;
            this.pop(this.box2);
        }

        if (this.completedOrders >= this.ctaAfterOrders && this.station2Unlocked && this.state !== FlowState.WAIT_CTA) {
            this.showCta();
        }
    }

    private showCta(): void {
        this.state = FlowState.WAIT_CTA;
        this.cta.active = true;
        this.cta.setScale(0, 0, 1);
        tween(this.cta)
            .to(0.35, { scale: v3(1, 1, 1) }, { easing: easing.backOut })
            .call(() => {
                tween(this.cta)
                    .repeatForever(
                        tween()
                            .to(0.55, { scale: v3(1.055, 1.055, 1) })
                            .to(0.55, { scale: v3(0.985, 0.985, 1) }),
                    )
                    .start();
            })
            .start();
        this.unlockBurst(this.cta.position);
        this.playTone(880, 0.16);
    }

    private createProgressBar(
        name: string,
        parent: Node,
        x: number,
        y: number,
        width: number,
        height: number,
        color = new Color(92, 224, 102, 255),
    ): ProgressBar {
        const root = this.ensureNode(name, parent, v3(x, y));
        this.drawShape('Background', root, v3(), (g) => {
            g.fillColor = new Color(31, 42, 45, 230);
            g.roundRect(-width * 0.5 - 2, -height * 0.5 - 2, width + 4, height + 4, height * 0.5);
            g.fill();
        });
        const fill = this.drawShape('Fill', root, v3(-width * 0.5, 0), (g) => {
            g.fillColor = color;
            g.roundRect(0, -height * 0.5, width, height, height * 0.5);
            g.fill();
        });
        fill.setScale(1, 1, 1);
        return { root, fill };
    }

    private async playProgress(bar: ProgressBar, duration: number): Promise<void> {
        bar.root.active = true;
        bar.fill.setScale(0.001, 1, 1);
        await new Promise<void>((resolve) => {
            tween(bar.fill)
                .to(duration, { scale: v3(1, 1, 1) })
                .call(resolve)
                .start();
        });
        bar.root.active = false;
    }

    private setProgress(bar: ProgressBar, value: number): void {
        const amount = Math.max(0.001, Math.min(1, value));
        tween(bar.fill).to(0.16, { scale: v3(amount, 1, 1) }).start();
    }

    private createHint(name: string, parent: Node, text: string, position: Vec3): Node {
        const root = this.ensureNode(name, parent, position);
        const label = this.createLabel('Label', root, text, 19, Color.WHITE, 190, 42, v3());
        const outline = label.node.getComponent(LabelOutline) ?? label.node.addComponent(LabelOutline);
        outline.color = new Color(43, 55, 50, 255);
        outline.width = 4;
        this.createLabel('Hand', root, '☝', 35, Color.WHITE, 55, 55, v3(0, -42));
        tween(root)
            .repeatForever(
                tween()
                    .by(0.45, { position: v3(0, 9, 0) }, { easing: easing.sineInOut })
                    .by(0.45, { position: v3(0, -9, 0) }, { easing: easing.sineInOut }),
            )
            .start();
        return root;
    }

    private drawCustomer(g: Graphics, soldier: boolean, weapon: number): void {
        g.clear();
        if (soldier) {
            g.fillColor = new Color(210, 171, 52, 255);
            g.roundRect(-13, -23, 26, 34, 8);
            g.fill();
            g.fillColor = new Color(248, 211, 79, 255);
            g.circle(0, 18, 13);
            g.fill();
            g.fillColor = new Color(91, 78, 42, 255);
            g.rect(-13, 16, 26, 7);
            g.fill();
            g.strokeColor = weapon === 1
                ? new Color(53, 59, 63, 255)
                : new Color(57, 207, 240, 255);
            g.lineWidth = weapon === 1 ? 6 : 8;
            g.moveTo(7, 3);
            g.lineTo(28, 14);
            g.stroke();
        } else {
            g.fillColor = new Color(239, 244, 237, 255);
            g.roundRect(-13, -23, 26, 35, 8);
            g.fill();
            g.fillColor = new Color(223, 165, 121, 255);
            g.circle(0, 19, 13);
            g.fill();
            g.fillColor = new Color(90, 66, 48, 255);
            g.arc(0, 21, 14, Math.PI, Math.PI * 2, false);
            g.lineTo(14, 23);
            g.fill();
            g.fillColor = new Color(54, 183, 191, 255);
            g.rect(-13, -6, 5, 17);
            g.rect(8, -6, 5, 17);
            g.fill();
        }
        g.strokeColor = new Color(48, 55, 55, 255);
        g.lineWidth = 5;
        g.moveTo(-6, -21);
        g.lineTo(-8, -32);
        g.moveTo(6, -21);
        g.lineTo(8, -32);
        g.stroke();
    }

    private updateMoney(): void {
        this.moneyLabel.string = String(this.money);
        tween(this.coinNode)
            .to(0.09, { scale: v3(1.25, 1.25, 1) })
            .to(0.12, { scale: v3(1, 1, 1) })
            .start();
    }

    private moveNode(node: Node, target: Vec3, duration: number): Promise<void> {
        return new Promise<void>((resolve) => {
            tween(node)
                .to(duration, { position: target.clone() }, { easing: easing.sineInOut })
                .call(resolve)
                .start();
        });
    }

    private bossPulse(): void {
        tween(this.boss)
            .to(0.12, { scale: v3(1.08, 0.93, 1) })
            .to(0.16, { scale: v3(1, 1, 1) })
            .start();
    }

    private pop(node: Node): void {
        const original = node.scale.clone();
        node.setScale(original.x * 0.75, original.y * 0.75, 1);
        tween(node)
            .to(0.22, { scale: original }, { easing: easing.backOut })
            .start();
    }

    private unlockBurst(position: Vec3): void {
        const colors = [
            new Color(255, 216, 64, 255),
            new Color(63, 224, 255, 255),
            new Color(255, 130, 76, 255),
        ];
        for (let i = 0; i < 14; i++) {
            const angle = Math.PI * 2 * i / 14;
            const dot = this.drawShape('UnlockSpark', this.effectsRoot, position.clone(), (g) => {
                g.fillColor = colors[i % colors.length];
                g.circle(0, 0, 5);
                g.fill();
            });
            tween(dot)
                .to(0.55, {
                    position: v3(position.x + Math.cos(angle) * 90, position.y + Math.sin(angle) * 65, 0),
                    scale: v3(0.1, 0.1, 1),
                }, { easing: easing.quadOut })
                .call(() => dot.destroy())
                .start();
        }
    }

    private transformBurst(position: Vec3): void {
        for (let i = 0; i < 9; i++) {
            const smoke = this.drawShape('TransformSmoke', this.effectsRoot, position.clone(), (g) => {
                g.fillColor = new Color(238, 244, 224, 210);
                g.circle(0, 0, 9);
                g.fill();
            });
            const angle = Math.PI * 2 * i / 9;
            tween(smoke)
                .to(0.4, {
                    position: v3(position.x + Math.cos(angle) * 36, position.y + Math.sin(angle) * 34, 0),
                    scale: v3(1.8, 1.8, 1),
                })
                .call(() => smoke.destroy())
                .start();
        }
    }

    private coinBurst(position: Vec3): void {
        for (let i = 0; i < 6; i++) {
            const coin = this.drawShape('CoinBurst', this.effectsRoot, position.clone(), (g) => {
                g.fillColor = new Color(255, 191, 25, 255);
                g.circle(0, 0, 6);
                g.fill();
            });
            tween(coin)
                .delay(i * 0.035)
                .to(0.55, { position: v3(139 + i * 8, 353 + (i % 2) * 15, 0), scale: v3(0.65, 0.65, 1) })
                .call(() => coin.destroy())
                .start();
        }
    }

    private hitBurst(position: Vec3): void {
        for (let i = 0; i < 7; i++) {
            const angle = Math.PI * 2 * i / 7;
            const dot = this.drawShape('Hit', this.effectsRoot, position.clone(), (g) => {
                g.fillColor = new Color(255, 105, 56, 255);
                g.circle(0, 0, 4);
                g.fill();
            });
            tween(dot)
                .to(0.25, {
                    position: v3(position.x + Math.cos(angle) * 28, position.y + Math.sin(angle) * 28, 0),
                    scale: v3(0.1, 0.1, 1),
                })
                .call(() => dot.destroy())
                .start();
        }
    }

    private playTone(frequency: number, duration: number): void {
        try {
            const AudioContextClass = (window as any).AudioContext || (window as any).webkitAudioContext;
            if (!AudioContextClass) return;
            const context = (window as any).__playableAudioContext || new AudioContextClass();
            (window as any).__playableAudioContext = context;
            if (context.state === 'suspended') void context.resume();
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.type = 'sine';
            oscillator.frequency.value = frequency;
            gain.gain.setValueAtTime(0.045, context.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.start();
            oscillator.stop(context.currentTime + duration);
        } catch {
            // Audio is decorative; restricted previews may intentionally block it.
        }
    }

    private createNode(name: string, parent: Node | any): Node {
        const node = new Node(name);
        node.layer = UI_LAYER;
        parent.addChild(node);
        return node;
    }

    private createPoint(name: string, parent: Node, position: Vec3): Node {
        return this.ensureNode(name, parent, position);
    }

    /**
     * Reuses serialized scene nodes so artists can move and rename their children
     * in Creator. A node is created only as a fallback for older scenes.
     */
    private ensureNode(name: string, parent: Node | any, fallbackPosition?: Vec3): Node {
        const existing = parent.getChildByName?.(name) as Node | null;
        if (existing) {
            existing.layer = UI_LAYER;
            return existing;
        }
        const node = this.createNode(name, parent);
        if (fallbackPosition) node.setPosition(fallbackPosition);
        return node;
    }

    private drawShape(
        name: string,
        parent: Node,
        position: Vec3,
        draw: (graphics: Graphics) => void,
    ): Node {
        // Serialized UI placeholders already have a Sprite renderer and are
        // used directly. Cocos 3.4.x permits only one UI renderer per node, so
        // Graphics is created only for nodes without a Sprite.
        const serialized = parent.getChildByName(name);
        if (serialized?.getComponent(Sprite)) {
            serialized.setPosition(position);
            serialized.getComponent(Sprite)!.enabled = true;
            return serialized;
        }

        const node = this.createNode(name, parent);
        node.setPosition(position);
        node.getComponent(UITransform) ?? node.addComponent(UITransform);
        const graphics = node.addComponent(Graphics);
        graphics.clear();
        draw(graphics);
        return node;
    }

    private createLabel(
        name: string,
        parent: Node,
        text: string,
        fontSize: number,
        color: Color,
        width: number,
        height: number,
        position: Vec3,
    ): Label {
        const node = this.ensureNode(name, parent);
        node.setPosition(position);
        const transform = node.getComponent(UITransform) ?? node.addComponent(UITransform);
        transform.setContentSize(width, height);
        const label = node.getComponent(Label) ?? node.addComponent(Label);
        label.string = text;
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 4;
        label.color = color;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.SHRINK;
        return label;
    }

    /**
     * Nodes carry a simple serialized Sprite/Label preview so the layout is
     * visible in Creator before pressing Play. Detailed Graphics replace that
     * preview only while the built-in placeholder art option is enabled.
     */
    private hideSerializedPreview(node: Node): void {
        const editorVisual = node.getChildByName('EditorVisual');
        if (editorVisual) editorVisual.active = false;
        const editorLabel = node.getChildByName('EditorLabel');
        if (editorLabel) editorLabel.active = false;
    }
}
