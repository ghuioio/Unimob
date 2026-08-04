import { _decorator, Color, Component, Graphics, Label, LabelOutline, Layers, Node, tween, UITransform, v3, Vec3 } from 'cc';
import { WeaponType } from './WeaponRackController';

const { ccclass } = _decorator;
const UI_LAYER = Layers.BitMask.UI_2D;

interface ProgressBar {
    root: Node;
    fill: Node;
}

/** Builds and updates the lightweight HUD on the serialized Canvas markers. */
@ccclass('FlowUIController')
export class FlowUIController extends Component {
    private canvas: Node | null = null;
    private moneyLabel: Label | null = null;
    private bossBar: ProgressBar | null = null;
    private orderBars: ProgressBar[] = [];
    private machineBars: ProgressBar[] = [];
    private soldierBars: ProgressBar[] = [];
    private hint1: Node | null = null;
    private hint2: Node | null = null;
    private cta: Node | null = null;
    private bossTarget: Node | null = null;
    private soldierTargets: Array<Node | null> = [null, null, null, null, null, null];
    private readonly healthLocalPosition = new Vec3();
    private readonly healthWorldPosition = new Vec3();
    private built = false;

    initialize(startingCoins: number): void {
        if (this.built) return;
        this.built = true;
        this.canvas = (this.node.scene?.getChildByName('Canvas') as unknown as Node | null) ?? null;
        if (!this.canvas) return;

        this.buildMoney(startingCoins);
        this.buildBossHealth();
        this.buildProgressBars();
        this.hint1 = this.buildHint('Hint1', -145, -335, 'TAP TO UNLOCK  50');
        this.hint2 = this.buildHint('Hint2', 145, -335, 'UNLOCK STATION 2  •  50');
        this.hint1.active = false;
        this.hint2.active = false;
        this.buildCta();
    }

    setMoney(value: number): void {
        if (!this.moneyLabel) return;
        this.moneyLabel.string = String(value);
        tween(this.moneyLabel.node)
            .to(0.08, { scale: v3(1.2, 1.2, 1) })
            .to(0.12, { scale: v3(1, 1, 1) })
            .start();
    }

    showBossHealth(): void {
        if (this.bossBar) this.bossBar.root.active = true;
    }

    setBossHealth(fraction: number): void {
        if (this.bossBar) this.setBar(this.bossBar, fraction);
    }

    setBossHealthTarget(target: Node | null): void {
        this.bossTarget = target;
        this.updateHealthBarPositions();
    }

    showUnlockHint(station: 1 | 2): void {
        const hint = station === 1 ? this.hint1 : this.hint2;
        if (!hint) return;
        hint.active = true;
        tween(hint).repeatForever(
            tween().by(0.45, { position: v3(0, 8, 0) }).by(0.45, { position: v3(0, -8, 0) }),
        ).start();
    }

    hideUnlockHint(station: 1 | 2): void {
        const hint = station === 1 ? this.hint1 : this.hint2;
        if (hint) hint.active = false;
    }

    playOrderProgress(slot: number, duration: number): Promise<void> {
        return this.playBar(this.orderBars[slot], duration);
    }

    playMachineProgress(type: WeaponType, duration: number): Promise<void> {
        return this.playBar(this.machineBars[type - 1], duration);
    }

    showSoldierHealth(slot: number, fraction: number, target?: Node): void {
        const bar = this.soldierBars[slot];
        if (!bar) return;
        if (target) this.soldierTargets[slot] = target;
        bar.root.active = true;
        this.setBar(bar, fraction);
        this.updateHealthBarPositions();
    }

    hideSoldierHealth(slot: number): void {
        const bar = this.soldierBars[slot];
        if (bar) bar.root.active = false;
        this.soldierTargets[slot] = null;
    }

    update(): void {
        this.updateHealthBarPositions();
    }

    showCta(): void {
        if (!this.cta) return;
        this.cta.active = true;
        this.cta.setScale(0, 0, 1);
        tween(this.cta)
            .to(0.32, { scale: v3(1, 1, 1) }, { easing: 'backOut' })
            .call(() => tween(this.cta!).repeatForever(
                tween().to(0.55, { scale: v3(1.05, 1.05, 1) }).to(0.55, { scale: v3(0.98, 0.98, 1) }),
            ).start())
            .start();
    }

    private buildMoney(startingCoins: number): void {
        const root = this.marker('Money', 178, 365);
        const plate = this.graphicsNode('Plate', root);
        const g = plate.getComponent(Graphics)!;
        g.fillColor = new Color(21, 43, 43, 225);
        // Leave the left edge open for the imported 3D Coin FBX.
        g.roundRect(-30, -27, 98, 54, 24);
        g.fill();
        this.moneyLabel = this.labelNode('Value', root, String(startingCoins), 32, 72, 48, 19, 0);
    }

    private buildBossHealth(): void {
        const root = this.marker('BossHP', 0, 235);
        this.bossBar = this.createBar(root, 230, 13, new Color(247, 62, 56, 255));
        root.active = false;
    }

    private buildProgressBars(): void {
        const queueX = [-210, -126, -42, 42, 126, 210];
        for (let index = 0; index < 6; index++) {
            const root = new Node(`RuntimeOrder${index}`);
            this.canvas!.addChild(root);
            root.setPosition(queueX[index], -45, 0);
            root.layer = UI_LAYER;
            const bar = this.createBar(root, 58, 7, new Color(255, 210, 65, 255));
            bar.root.active = false;
            this.orderBars.push(bar);
        }

        for (const [index, x] of [-145, 145].entries()) {
            const root = this.marker(`Machine${index + 1}Progress`, x, -204);
            const bar = this.createBar(root, 88, 9, new Color(78, 219, 243, 255));
            bar.root.active = false;
            this.machineBars.push(bar);
        }

        const battleX = [-120, -72, -24, 24, 72, 120];
        const battleY = [118, 135, 121, 121, 135, 118];
        for (let index = 0; index < 6; index++) {
            const root = this.marker(`SoldierHP${index}`, battleX[index], battleY[index]);
            const bar = this.createBar(root, 42, 6, new Color(78, 224, 96, 255));
            bar.root.active = false;
            this.soldierBars.push(bar);
        }
    }

    private buildHint(name: string, fallbackX: number, fallbackY: number, text: string): Node {
        // Use the designer-placed scene node if it already exists on the Canvas;
        // otherwise create one at the fallback screen-space position.
        let root = this.canvas!.getChildByName(name);
        if (!root) {
            root = new Node(name);
            this.canvas!.addChild(root);
            root.setPosition(fallbackX, fallbackY, 0);
        }
        root.layer = UI_LAYER;
        // Add label + outline only if not already built.
        if (!root.getChildByName('Text')) {
            const label = this.labelNode('Text', root, text, 20, 280, 48, 0, 0);
            const outline = label.node.addComponent(LabelOutline);
            outline.color = new Color(32, 50, 48, 255);
            outline.width = 4;
        }
        return root;
    }

    private buildCta(): void {
        this.cta = new Node('CTA');
        this.canvas!.addChild(this.cta);
        this.cta.layer = UI_LAYER;
        this.cta.setPosition(0, 0, 0);
        const plate = this.graphicsNode('Plate', this.cta);
        const g = plate.getComponent(Graphics)!;
        g.fillColor = new Color(255, 177, 35, 255);
        g.roundRect(-190, -58, 380, 116, 28);
        g.fill();
        g.strokeColor = new Color(255, 232, 95, 255);
        g.lineWidth = 7;
        g.roundRect(-184, -52, 368, 104, 24);
        g.stroke();
        this.labelNode('Label', this.cta, 'PLAY NOW', 42, 350, 85, 0, 0);
        this.cta.active = false;
    }

    private marker(name: string, x: number, y: number): Node {
        let node = this.canvas!.getChildByName(name);
        if (!node) {
            node = new Node(name);
            this.canvas!.addChild(node);
        }
        node.layer = UI_LAYER;
        node.setPosition(x, y, 0);
        return node;
    }

    private createBar(root: Node, width: number, height: number, color: Color): ProgressBar {
        const background = this.graphicsNode('Background', root);
        const bg = background.getComponent(Graphics)!;
        bg.fillColor = new Color(25, 35, 38, 225);
        bg.roundRect(-width * 0.5 - 2, -height * 0.5 - 2, width + 4, height + 4, height * 0.5);
        bg.fill();
        const fill = this.graphicsNode('Fill', root);
        fill.setPosition(-width * 0.5, 0, 0);
        const fg = fill.getComponent(Graphics)!;
        fg.fillColor = color;
        fg.roundRect(0, -height * 0.5, width, height, height * 0.5);
        fg.fill();
        return { root, fill };
    }

    private playBar(bar: ProgressBar | undefined, duration: number): Promise<void> {
        if (!bar) return Promise.resolve();
        bar.root.active = true;
        bar.fill.setScale(0.001, 1, 1);
        return new Promise<void>((resolve) => tween(bar.fill)
            .to(duration, { scale: v3(1, 1, 1) })
            .call(() => {
                bar.root.active = false;
                resolve();
            })
            .start());
    }

    private setBar(bar: ProgressBar, fraction: number): void {
        const value = Math.max(0.001, Math.min(1, fraction));
        tween(bar.fill).to(0.14, { scale: v3(value, 1, 1) }).start();
    }

    private updateHealthBarPositions(): void {
        if (this.bossBar && this.bossBar.root.active) {
            this.positionHealthBar(this.bossBar.root, this.bossTarget, 130);
        }
        for (let index = 0; index < this.soldierBars.length; index++) {
            const bar = this.soldierBars[index];
            if (bar.root.active) this.positionHealthBar(bar.root, this.soldierTargets[index], 55);
        }
    }

    /** Keep a Canvas bar centered over its 3D world-space target. */
    private positionHealthBar(bar: Node, target: Node | null, yOffset: number): void {
        if (!target || !this.canvas) return;
        this.healthWorldPosition.set(target.worldPosition);
        this.healthWorldPosition.y += yOffset;
        const parent = bar.parent as (Node & { inverseTransformPoint?: (out: Vec3, point: Vec3) => Vec3 }) | null;
        if (parent && typeof parent.inverseTransformPoint === 'function') {
            parent.inverseTransformPoint(this.healthLocalPosition, this.healthWorldPosition);
            bar.setPosition(this.healthLocalPosition);
        }
    }

    private graphicsNode(name: string, parent: Node): Node {
        const node = new Node(name);
        node.layer = UI_LAYER;
        parent.addChild(node);
        node.addComponent(UITransform);
        node.addComponent(Graphics);
        return node;
    }

    private labelNode(name: string, parent: Node, text: string, size: number, width: number, height: number, x: number, y: number): Label {
        const node = new Node(name);
        node.layer = UI_LAYER;
        parent.addChild(node);
        node.setPosition(x, y, 0);
        node.addComponent(UITransform).setContentSize(width, height);
        const label = node.addComponent(Label);
        label.string = text;
        label.fontSize = size;
        label.lineHeight = size + 5;
        label.color = Color.WHITE;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.SHRINK;
        return label;
    }
}
