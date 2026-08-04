import { Node, SkeletalAnimation, tween, Vec3 } from 'cc';

export function findDeepChild(root: Node | null, name: string): Node | null {
    if (!root) return null;
    if (root.name === name) return root;
    for (const child of root.children) {
        const match = findDeepChild(child, name);
        if (match) return match;
    }
    return null;
}

export function playAnimation(root: Node | null, clipName: string): void {
    if (!root || !clipName) return;
    const animation = root.getComponent(SkeletalAnimation) ?? findSkeletalAnimation(root);
    animation?.play(clipName);
}

/** Imported FBX animations often live on an Armature child instead of the prefab root. */
function findSkeletalAnimation(root: Node): SkeletalAnimation | null {
    for (const child of root.children) {
        const animation = child.getComponent(SkeletalAnimation) ?? findSkeletalAnimation(child);
        if (animation) return animation;
    }
    return null;
}

export function faceToward2D(node: Node, fromWorldPos: Vec3, toWorldPos: Vec3): void {
    const dx = toWorldPos.x - fromWorldPos.x;
    const dy = toWorldPos.y - fromWorldPos.y;
    if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) return;
    const angleRad = Math.atan2(dy, dx);
    const rz = (angleRad - Math.PI / 2) * (180 / Math.PI);
    node.setRotationFromEuler(0, 0, rz);
}

export function moveToWorld(node: Node, destination: Vec3, duration: number, faceDestination = true): Promise<void> {
    if (faceDestination) {
        faceToward2D(node, node.worldPosition, destination);
    }
    const localTarget = new Vec3();
    const parent = node.parent as (Node & { inverseTransformPoint?: (out: Vec3, point: Vec3) => Vec3 }) | null;
    // cc.Scene is Node-like but does not expose inverseTransformPoint in the
    // 3.4.2 web runtime. A scene root has an identity transform, so world and
    // local coordinates are the same in that case.
    if (parent && typeof parent.inverseTransformPoint === 'function') {
        parent.inverseTransformPoint(localTarget, destination);
    } else {
        localTarget.set(destination);
    }

    return new Promise<void>((resolve) => {
        tween(node)
            .to(duration, { position: localTarget }, { easing: 'sineInOut' })
            .call(resolve)
            .start();
    });
}

export function waitSeconds(owner: { scheduleOnce: (callback: () => void, delay: number) => void }, seconds: number): Promise<void> {
    return new Promise<void>((resolve) => owner.scheduleOnce(resolve, seconds));
}

