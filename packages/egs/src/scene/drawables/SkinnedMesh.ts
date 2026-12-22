import { ContentBridge, hasManagedContentAPI, ManagedContentBridge } from '../../ContentAPI.js';
import type { BufferGeometry, TriangleList } from '../../elements/geometries/containers/BufferGeometry.js';
import type { Material } from '../../elements/materials/Material.js';
import { Mesh } from './Mesh.js';
import { Matrix4 } from '../../math/Matrix4.js';
import { Vector4 } from '../../math/Vector4.js';
import { Box3 } from '../../math/Box3.js';
import { Vector3 } from '../../math/Vector3.js';
import type { Raycaster, Intersection } from '../tools/Raycaster.js';
import { Ray } from '../../math/Ray.js';
import { SkinningShaderComponent } from '../../renderer/shader/components/SkinningShaderComponent.js';
import { Texture2D } from '../../elements/textures/Texture2D.js';
import type { Nullable } from '../../utils/Utils.js';
import type { SourceTexture } from '../../elements/textures/SourceTexture.js';
import { TypeAssert } from '../tools/TypeAssert.js';

const tempMatrix = new Matrix4();
const tempBoneMatrix = new Matrix4();
const tempBox = new Box3();
const tempLocalRay = new Ray();
const tempBoneRay = new Ray();
const tempHitPoint = new Vector3();

/**
 * Minimum skin weight ratio (relative to a vertex's total skin weight) required to include
 * a vertex in a bone's local bounding box (`< 0.25` guarantees every 4-joint vertex is covered
 * by at least its dominant bone while filtering `< 5%` cross-joint feathering tails).
 */
const BONE_BBOX_MIN_WEIGHT_RATIO = 0.05;

function transformRayByBoneInverse(target: Ray, source: Ray, elements: ArrayLike<number>, offset: number): boolean {
    if (
        elements[offset + 3] === 0 &&
        elements[offset + 7] === 0 &&
        elements[offset + 11] === 0 &&
        elements[offset + 15] === 1
    ) {
        const c0x = elements[offset];
        const c0y = elements[offset + 1];
        const c0z = elements[offset + 2];
        const c1x = elements[offset + 4];
        const c1y = elements[offset + 5];
        const c1z = elements[offset + 6];
        const c2x = elements[offset + 8];
        const c2y = elements[offset + 9];
        const c2z = elements[offset + 10];
        const tx = elements[offset + 12];
        const ty = elements[offset + 13];
        const tz = elements[offset + 14];

        const r0x = c1y * c2z - c1z * c2y;
        const r0y = c1z * c2x - c1x * c2z;
        const r0z = c1x * c2y - c1y * c2x;
        const det = c0x * r0x + c0y * r0y + c0z * r0z;
        if (Math.abs(det) <= 1e-12) {
            return false;
        }
        const invDet = 1 / det;
        const r1x = c2y * c0z - c2z * c0y;
        const r1y = c2z * c0x - c2x * c0z;
        const r1z = c2x * c0y - c2y * c0x;
        const r2x = c0y * c1z - c0z * c1y;
        const r2y = c0z * c1x - c0x * c1z;
        const r2z = c0x * c1y - c0y * c1x;

        const ox = (source.origin.x - tx) * invDet;
        const oy = (source.origin.y - ty) * invDet;
        const oz = (source.origin.z - tz) * invDet;
        const dx = source.direction.x * invDet;
        const dy = source.direction.y * invDet;
        const dz = source.direction.z * invDet;

        target.origin.set(
            r0x * ox + r0y * oy + r0z * oz,
            r1x * ox + r1y * oy + r1z * oz,
            r2x * ox + r2y * oy + r2z * oz,
        );
        target.direction.set(
            r0x * dx + r0y * dy + r0z * dz,
            r1x * dx + r1y * dy + r1z * dz,
            r2x * dx + r2y * dy + r2z * dz,
        );
        return true;
    }

    tempBoneMatrix.fromArray(elements, offset);
    if (Math.abs(tempBoneMatrix.determinant()) <= 1e-12) {
        return false;
    }
    target.copy(source).applyMatrix4(tempMatrix.getInverse(tempBoneMatrix));
    return true;
}

/**
 * This is a spacial mesh for skeletal mesh.
 */
export class SkinnedMesh<M extends Material = Material, T extends SourceTexture | Texture2D = Texture2D> extends Mesh {
    readonly isSkinnedMesh: boolean = true;
    /**
     * The name of instance's class.
     */
    className() {
        return 'SkinnedMesh';
    }

    boneMatricesTexture: Nullable<T> = null;
    boneMatricesBuffer: Nullable<Float32Array> = null;

    private boundingBox: Nullable<Box3> = null;
    private boneBoundingBoxes: Box3[] = [];

    /**
     * @internal
     */
    get boneTextureSize(): number {
        return this.boneMatricesTexture!.width;
    }

    /**
     * @internal
     */
    get boneCount(): number {
        return this.boneMatricesBuffer!.length / 16;
    }

    /**
     * @internal
     */
    get isBound(): boolean {
        return this.boneMatricesTexture !== null;
    }

    constructor(geometry?: BufferGeometry<TriangleList>, material?: M | M[]) {
        super(geometry, material);
        this.type = 'SkinnedMesh';
    }

    /**
     * Special raycast for skinned mesh
     */
    raycastJsImpl(raycaster: Raycaster, intersects: Intersection[]): void {
        if (this.isBound) {
            if (!raycaster.ray.intersectsBox(this.worldBoundingBox)) {
                return;
            }
            const buf = this.boneMatricesBuffer;
            if (!buf) {
                return;
            }
            if (!transformRayByBoneInverse(tempLocalRay, raycaster.ray, this.matrixWorld._elements, 0)) {
                return;
            }
            const count = this.boneBoundingBoxes.length;
            const near = raycaster.near;
            const far = raycaster.far;

            for (let i = 0; i < count; ++i) {
                const bbox = this.boneBoundingBoxes[i];
                if (bbox.isEmpty()) {
                    continue;
                }
                if (!transformRayByBoneInverse(tempBoneRay, tempLocalRay, buf, i * 16)) {
                    continue;
                }
                if (tempBoneRay.intersectBox(bbox, tempHitPoint) !== null) {
                    this.getBoneMatrixAt(tempBoneMatrix, i);
                    tempHitPoint.applyMatrix4(tempBoneMatrix).applyMatrix4(this.matrixWorld);
                    const distance = raycaster.ray.origin.distanceTo(tempHitPoint);
                    if (distance >= near && distance <= far) {
                        intersects.push({
                            distance,
                            point: tempHitPoint.clone(),
                            object: this,
                            primitiveIndex: 0,
                        });
                    }
                }
            }
        } else {
            super.raycastJsImpl(raycaster, intersects);
        }
    }

    /**
     * Copy skinned mesh with shared skeleton.
     */
    copy(source: SkinnedMesh<M, T>, recursive?: boolean): this {
        super.copy(source, recursive);
        this.boneMatricesTexture = source.boneMatricesTexture;
        this.boneMatricesBuffer = source.boneMatricesBuffer;
        this.boneBoundingBoxes = source.boneBoundingBoxes;
        this.boundingBox = source.boundingBox;
        return this;
    }

    /**
     * Clone skinned mesh with shared skeleton.
     */
    clone(recursive?: boolean): SkinnedMesh<M, T> {
        return new SkinnedMesh<M, T>().copy(this, recursive);
    }

    /**
     * Bind skeleton to skinned mesh by bone texture in skeleton
     * @internal
     */
    bind(texture: T) {
        this.boneMatricesTexture = texture;
        if (texture instanceof Texture2D) {
            this.boneMatricesBuffer = (texture as Texture2D).source.main.source as Float32Array;
        } else if (TypeAssert.isSourceTexture(texture)) {
            this.boneMatricesBuffer = texture.getLevelLayerSource(0) as Float32Array;
        }

        this.getMaterials().forEach(m => {
            m.addComponent(new SkinningShaderComponent());
        });
        if (hasManagedContentAPI() && ManagedContentBridge.isContentOwnGeometricData()) {
            ContentBridge.skinnedMeshSetSkeleton(this);
        } else {
            this.computeBoneBoundingBoxes();
        }
        this.update();
    }

    /**
     * Compute bone bounding boxes in local space for raycast
     */
    private computeBoneBoundingBoxes() {
        const boneCount = this.boneCount;
        const boneBoundingBoxes = Array.from({ length: boneCount }, () => new Box3());
        const position = this.geometry.attributes.position;
        const joints = this.geometry.attributes.joints;
        const weights = this.geometry.attributes.weights;
        const count = position.count;
        const vertex = new Vector3();
        for (let i = 0; i < count; ++i) {
            const wx = weights.getX(i);
            const wy = weights.getY(i);
            const wz = weights.getZ(i);
            const ww = weights.getW(i);
            const weightSum = wx + wy + wz + ww;
            if (weightSum <= 0) {
                continue;
            }
            const threshold = weightSum * BONE_BBOX_MIN_WEIGHT_RATIO;
            vertex.fromBufferAttribute(position, i);
            if (wx > threshold) {
                const jointIdx = joints.getX(i);
                if (jointIdx >= 0 && jointIdx < boneCount) {
                    boneBoundingBoxes[jointIdx].expandByPoint(vertex);
                }
            }
            if (wy > threshold) {
                const jointIdx = joints.getY(i);
                if (jointIdx >= 0 && jointIdx < boneCount) {
                    boneBoundingBoxes[jointIdx].expandByPoint(vertex);
                }
            }
            if (wz > threshold) {
                const jointIdx = joints.getZ(i);
                if (jointIdx >= 0 && jointIdx < boneCount) {
                    boneBoundingBoxes[jointIdx].expandByPoint(vertex);
                }
            }
            if (ww > threshold) {
                const jointIdx = joints.getW(i);
                if (jointIdx >= 0 && jointIdx < boneCount) {
                    boneBoundingBoxes[jointIdx].expandByPoint(vertex);
                }
            }
        }
        this.boneBoundingBoxes = boneBoundingBoxes;
    }

    /**
     * Update local bboxes when bones change
     * @internal
     */
    updateLocalBounding() {
        if (this.isBound) {
            if (hasManagedContentAPI() && ManagedContentBridge.isContentOwnGeometricData()) {
                this.boundingBox = ManagedContentBridge.meshGetLocalBBox(this);
            } else {
                const localBox = new Box3();
                for (let i = 0; i < this.boneCount; ++i) {
                    tempBox.copy(this.boneBoundingBoxes[i]);
                    this.getBoneMatrixAt(tempMatrix, i);
                    localBox.union(tempBox.applyMatrix4(tempMatrix));
                }
                this.boundingBox = localBox;
            }
        } else {
            this.boundingBox = this.geometry.getBoundingBox();
        }
    }

    updateBoundings(): void {
        if (hasManagedContentAPI() && ManagedContentBridge.isContentOwnGeometricData()) {
            this.updateWorldMatrix(true, false);
        }
        this.worldBoundingBox.copy(this.getBoundingBox()).applyMatrix4(this.matrixWorld);
        this.worldBoundingBox.getBoundingSphere(this.worldBoundingSphere); // to opt
        this.worldBoundingDirty = false;
    }

    /**
     * Compute animated position
     */
    applyBoneTransform(index: number, vector: Vector3) {
        const geometry = this.geometry;

        const _joints = new Vector4();
        const _weights = new Vector4();
        const _basePosition = new Vector3();
        const _matrix4 = new Matrix4();
        const _vector3 = new Vector3();

        _joints.fromBufferAttribute(geometry.attributes.joints, index);
        _weights.fromBufferAttribute(geometry.attributes.weights, index);
        _basePosition.copy(vector);

        vector.set(0, 0, 0);
        for (let i = 0; i < 4; i++) {
            const weight = _weights.getComponent(i);
            if (weight !== 0) {
                const boneIndex = _joints.getComponent(i);
                this.getBoneMatrixAt(_matrix4, boneIndex);
                vector.addScaledVector(_vector3.copy(_basePosition).applyMatrix4(_matrix4), weight);
            }
        }
    }

    /**
     * Update bone matrices and local bounding
     */
    update() {
        // better way to get bone matrix in texture?
        ContentBridge.skinnedMeshSyncBoneMatrices(this);
        this.updateLocalBounding();
        this.updateBoundings();
        this.notifySceneChange();
    }

    /**
     * get local bbox which is not only related to geometry
     */
    getBoundingBox(): Box3 {
        if (this.boundingBox === null) {
            this.updateLocalBounding();
        }
        return this.boundingBox!;
    }

    private getBoneMatrixAt(matrix: Matrix4, index: number): void {
        matrix.fromArray(this.boneMatricesBuffer!, index * 16);
    }
}
