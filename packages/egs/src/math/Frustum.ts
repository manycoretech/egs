import { Plane } from './Plane.js';
import { Matrix4 } from './Matrix4.js';
import { Vector3 } from './Vector3.js';
import { Sphere } from './Sphere.js';
import type { Box3 } from './Box3.js';
import type { Object3D } from '../scene/Object3D.js';
import type { Sprite } from '../scene/drawables/Sprite.js';
import type { PerspectiveCamera } from '../scene/cameras/PerspectiveCamera.js';

/**
 * Viewing frustum represented by six clipping planes.
 */
export class Frustum {
    /**
     * Array of 6 {@link Plane| planes}.
     */
    planes: Plane[];
    /**
     * The eight vertex's position of frustum
     */
    corners: Vector3[];

    constructor(p0?: Plane, p1?: Plane, p2?: Plane, p3?: Plane, p4?: Plane, p5?: Plane) {
        this.planes = [
            p0 !== undefined ? p0 : new Plane(),
            p1 !== undefined ? p1 : new Plane(),
            p2 !== undefined ? p2 : new Plane(),
            p3 !== undefined ? p3 : new Plane(),
            p4 !== undefined ? p4 : new Plane(),
            p5 !== undefined ? p5 : new Plane(),
        ];
        this.corners = [
            new Vector3(),
            new Vector3(),
            new Vector3(),
            new Vector3(),
            new Vector3(),
            new Vector3(),
            new Vector3(),
            new Vector3(),
        ];
        return this;
    }
    /**
     * Sets the frustum from the passed planes. No plane order is implied.
     * Note that this method only copies the values from the given objects.
     */
    set(p0: Plane, p1: Plane, p2: Plane, p3: Plane, p4: Plane, p5: Plane): Frustum {
        const planes = this.planes;
        planes[0].copy(p0);
        planes[1].copy(p1);
        planes[2].copy(p2);
        planes[3].copy(p3);
        planes[4].copy(p4);
        planes[5].copy(p5);
        return this;
    }
    /**
     * Return a new Frustum with the same parameters as this one.
     */
    clone(): Frustum {
        return new Frustum().copy(this);
    }
    /**
     * Copies the properties of the passed {@link Frustum| frustum} into this one.
     * @param frustum The frustum to copy.
     */
    copy(frustum: Frustum): Frustum {
        const planes = this.planes;
        for (let i = 0; i < 6; i++) {
            planes[i].copy(frustum.planes[i]);
        }
        return this;
    }
    /**
     * Return the {@link corners| corners}.
     */
    getCorners(): Vector3[] {
        return this.corners;
    }
    /**
     * Sets the frustum by a transform matrix.
     */
    setFromMatrix(m: Matrix4): Frustum {
        const planes = this.planes;
        const me = m._elements;
        const me0 = me[0],
            me1 = me[1],
            me2 = me[2],
            me3 = me[3],
            me4 = me[4],
            me5 = me[5],
            me6 = me[6],
            me7 = me[7],
            me8 = me[8],
            me9 = me[9],
            me10 = me[10],
            me11 = me[11],
            me12 = me[12],
            me13 = me[13],
            me14 = me[14],
            me15 = me[15];
        planes[0].setComponents(me3 - me0, me7 - me4, me11 - me8, me15 - me12).normalize();
        planes[1].setComponents(me3 + me0, me7 + me4, me11 + me8, me15 + me12).normalize();
        planes[2].setComponents(me3 + me1, me7 + me5, me11 + me9, me15 + me13).normalize();
        planes[3].setComponents(me3 - me1, me7 - me5, me11 - me9, me15 - me13).normalize();
        planes[4].setComponents(me3 - me2, me7 - me6, me11 - me10, me15 - me14).normalize();
        planes[5].setComponents(me3 + me2, me7 + me6, me11 + me10, me15 + me14).normalize();

        const corners = this.corners;
        tmpInverseMat4.getInverse(m);
        corners[0].set(-1, -1, -1).applyMatrix4(tmpInverseMat4);
        corners[1].set(1, -1, -1).applyMatrix4(tmpInverseMat4);
        corners[2].set(1, -1, 1).applyMatrix4(tmpInverseMat4);
        corners[3].set(-1, -1, 1).applyMatrix4(tmpInverseMat4);
        corners[4].set(-1, 1, -1).applyMatrix4(tmpInverseMat4);
        corners[5].set(1, 1, -1).applyMatrix4(tmpInverseMat4);
        corners[6].set(1, 1, 1).applyMatrix4(tmpInverseMat4);
        corners[7].set(-1, 1, 1).applyMatrix4(tmpInverseMat4);
        return this;
    }
    /**
     * Checks whether the {@link Object3D| object}'s {@link BufferGeometry.boundingSphere| bounding} is intersecting the frustum.
     * Note that the object must have a {@link BufferGeometry| geometry} so that the bounding sphere can be calculated.
     */
    intersectsObject(object: Object3D): boolean {
        const geometry = (object as any).geometry;
        if (geometry.boundingSphere === null) {
            geometry.computeBoundingSphere();
        }
        tmpSphere.copy(geometry.boundingSphere).applyMatrix4(object.matrixWorld);
        return this.intersectsSphere(tmpSphere);
    }
    /**
     * Checks whether the {@link Sprite| sprite} is intersecting the frustum.
     */
    intersectsSprite(sprite: Sprite): boolean {
        tmpSphere.center.set(0, 0, 0);
        tmpSphere.radius = 0.7071067811865476;
        tmpSphere.applyMatrix4(sprite.matrixWorld);
        return this.intersectsSphere(tmpSphere);
    }
    /**
     * Return true if {@link Sphere| sphere} intersects with this frustum.
     * @param sphere {@link Sphere| Sphere} to check for intersection.
     */
    intersectsSphere(sphere: Sphere): boolean {
        const planes = this.planes;
        const center = sphere.center;
        const negRadius = -sphere.radius;
        for (let i = 0; i < 6; i++) {
            const distance = planes[i].distanceToPoint(center);
            if (distance < negRadius) {
                return false;
            }
        }
        return true;
    }
    /**
     * Return true if {@link Box3| box} intersects with this frustum.
     * @param box {@link Box3| Box3} to check for intersection.
     */
    intersectsBox(box: Box3): boolean {
        const planes = this.planes;
        const boxMaxX = box.max.x;
        const boxMaxY = box.max.y;
        const boxMaxZ = box.max.z;
        const boxMinX = box.min.x;
        const boxMinY = box.min.y;
        const boxMinZ = box.min.z;

        for (let i = 0; i < 6; i++) {
            const plane = planes[i];
            const normal = plane.normal;
            // corner at max distance
            tmpVec3.x = normal.x > 0 ? boxMaxX : boxMinX;
            tmpVec3.y = normal.y > 0 ? boxMaxY : boxMinY;
            tmpVec3.z = normal.z > 0 ? boxMaxZ : boxMinZ;
            if (plane.distanceToPoint(tmpVec3) < 0) {
                return false;
            }
        }
        return true;
    }
    /**
     * Checks to see if the frustum contains the {@link Vector3| point}.
     * @param point {@link Vector3| Vector3} to test.
     */
    containsPoint(point: Vector3): boolean {
        const planes = this.planes;
        for (let i = 0; i < 6; i++) {
            if (planes[i].distanceToPoint(point) < 0) {
                return false;
            }
        }
        return true;
    }
    /**
     * Return a value to represent the closest distance between camera and box, if there are any part of bos inside the frustum.
     */
    getCameraClosestDistanceFromBoxes(camera: PerspectiveCamera, boxes: Box3[]) {
        const points = [];
        this.setFromMatrix(tmpMat4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        cameraPos.setFromMatrixPosition(camera.matrixWorld);
        cameraDirection.set(
            camera.matrixWorld._elements[8],
            camera.matrixWorld._elements[9],
            camera.matrixWorld._elements[10],
        );

        const frustumCorners = this.corners;
        const frustumPlanes = this.planes;
        for (let i = 0; i < boxes.length; i++) {
            const box = boxes[i];
            const boxCorners = box.getCorners();
            const boxPlanes = box.getPlanes();
            // step 1, check all 8 points
            for (let j = 0; j < boxCorners.length; j++) {
                if (isPointInsideFrustum(boxCorners[j], this)) {
                    points.push(boxCorners[j]);
                }
            }

            // step 2, check each box plane and frustum plane
            boxFrustumIntersect(frustumCorners, frustumPlanes, boxCorners, boxPlanes, box, this, cameraPos, points);
        }

        let near = points.length === 0 ? 1 : Infinity;
        points.forEach(point => {
            const distance = pointTmp.copy(cameraPos).sub(point).dot(cameraDirection);
            near = Math.min(near, distance);
        });
        return Math.max(1, near);
    }

    /**
     * Prepare zero-allocation pyramid depth query state from a perspective camera.
     * @internal
     */
    preparePyramidDepthQuery(camera: PerspectiveCamera): void {
        this.setFromMatrix(tmpMat4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        const me = camera.matrixWorld._elements;
        pyrCamX = me[12];
        pyrCamY = me[13];
        pyrCamZ = me[14];

        let bx = me[8];
        let by = me[9];
        let bz = me[10];
        const bLenSq = bx * bx + by * by + bz * bz;
        if (bLenSq > 1e-24) {
            const invLen = 1 / Math.sqrt(bLenSq);
            bx *= invLen;
            by *= invLen;
            bz *= invLen;
        } else {
            bx = 0;
            by = 0;
            bz = 1;
        }
        pyrBackX = bx;
        pyrBackY = by;
        pyrBackZ = bz;
        pyrAbsBackX = Math.abs(bx);
        pyrAbsBackY = Math.abs(by);
        pyrAbsBackZ = Math.abs(bz);

        const corners = this.corners;
        let minCos = Infinity;
        for (let k = 0; k < 4; k++) {
            const corner = corners[FAR_CORNER_INDICES[k]];
            const dx = corner.x - pyrCamX;
            const dy = corner.y - pyrCamY;
            const dz = corner.z - pyrCamZ;
            const lenSq = dx * dx + dy * dy + dz * dz;
            if (lenSq > 1e-24) {
                const invLen = 1 / Math.sqrt(lenSq);
                const rdx = dx * invLen;
                const rdy = dy * invLen;
                const rdz = dz * invLen;
                pyrRayDirX[k] = rdx;
                pyrRayDirY[k] = rdy;
                pyrRayDirZ[k] = rdz;
                const cosVal = -(rdx * bx + rdy * by + rdz * bz);
                pyrRayCos[k] = cosVal;
                if (cosVal < minCos) {
                    minCos = cosVal;
                }
            } else {
                pyrRayDirX[k] = 0;
                pyrRayDirY[k] = 0;
                pyrRayDirZ[k] = 0;
                pyrRayCos[k] = 0;
                minCos = 0;
            }
        }

        if (minCos > 1e-4 && Number.isFinite(minCos)) {
            const c = Math.max(0, Math.min(1, minCos - 1e-5));
            pyrConeCosSq = c * c;
            pyrConeSin = Math.sqrt(Math.max(0, 1 - pyrConeCosSq));
            pyrHasValidCone = true;
        } else {
            pyrConeCosSq = 0;
            pyrConeSin = 1;
            pyrHasValidCone = false;
        }
    }

    /**
     * Tier 1: O(1) conservative sphere rejection against behind-camera half-space and enclosing cone.
     * @internal
     */
    isSphereOutsidePreparedPyramid(sphere: Sphere): boolean {
        const radius = sphere.radius;
        const center = sphere.center;
        if (
            !Number.isFinite(radius) ||
            radius < 0 ||
            !Number.isFinite(center.x) ||
            !Number.isFinite(center.y) ||
            !Number.isFinite(center.z)
        ) {
            return false;
        }
        const vx = center.x - pyrCamX;
        const vy = center.y - pyrCamY;
        const vz = center.z - pyrCamZ;
        const centerDepth = -(vx * pyrBackX + vy * pyrBackY + vz * pyrBackZ);
        if (centerDepth + radius <= 0) {
            return true;
        }
        if (pyrHasValidCone) {
            const vLenSq = vx * vx + vy * vy + vz * vz;
            const perpSq = Math.max(0, vLenSq - centerDepth * centerDepth);
            const rhs = radius + centerDepth * pyrConeSin;
            if (pyrConeCosSq * perpSq > rhs * rhs) {
                return true;
            }
        }
        return false;
    }

    /**
     * Tier 2 (branch-and-bound) + Tier 3 (O(1) p/n-vertex inside fast path) + exact scalar 12-edge clip & 4-ray slab.
     * Zero heap allocations.
     * @internal
     */
    accumulateBoxInPreparedPyramid(box: Box3, isCaster: boolean, out: SpotShadowDistanceBounds): void {
        const x0 = box.min.x;
        const y0 = box.min.y;
        const z0 = box.min.z;
        const x1 = box.max.x;
        const y1 = box.max.y;
        const z1 = box.max.z;
        if (x1 < x0 || y1 < y0 || z1 < z0) {
            return;
        }

        // Tier 2: O(1) unclipped AABB depth bounds along cameraBackward
        const cx = 0.5 * x0 + 0.5 * x1;
        const cy = 0.5 * y0 + 0.5 * y1;
        const cz = 0.5 * z0 + 0.5 * z1;
        const hx = 0.5 * x1 - 0.5 * x0;
        const hy = 0.5 * y1 - 0.5 * y0;
        const hz = 0.5 * z1 - 0.5 * z0;

        const centerDepth = (pyrCamX - cx) * pyrBackX + (pyrCamY - cy) * pyrBackY + (pyrCamZ - cz) * pyrBackZ;
        const depthRadius = hx * pyrAbsBackX + hy * pyrAbsBackY + hz * pyrAbsBackZ;

        const boxMaxDepth = centerDepth + depthRadius;
        if (!(boxMaxDepth > 0)) {
            return;
        }
        const rawMinDepth = centerDepth - depthRadius;
        const boxMinDepth = rawMinDepth > 0 ? rawMinDepth : 0;

        if (!isCaster) {
            if (boxMaxDepth <= out.sceneMax) {
                return;
            }
        } else if (boxMinDepth >= out.casterMin && boxMaxDepth <= out.sceneMax) {
            return;
        }

        // Tier 3: 4 side-plane p-vertex / n-vertex test
        const planes = this.planes;
        let fullyInside = true;
        for (let j = 0; j < 4; j++) {
            const p = planes[j];
            const nx = p.normal.x;
            const ny = p.normal.y;
            const nz = p.normal.z;
            const px = nx >= 0 ? x1 : x0;
            const py = ny >= 0 ? y1 : y0;
            const pz = nz >= 0 ? z1 : z0;
            const pDist = px * nx + py * ny + pz * nz + p.constant;
            if (!(pDist >= 0)) {
                return;
            }
            if (fullyInside) {
                const nDist =
                    (nx >= 0 ? x0 : x1) * nx + (ny >= 0 ? y0 : y1) * ny + (nz >= 0 ? z0 : z1) * nz + p.constant;
                if (nDist < 0) {
                    fullyInside = false;
                }
            }
        }

        if (fullyInside) {
            if (boxMaxDepth > out.sceneMax) {
                out.sceneMax = boxMaxDepth;
            }
            if (isCaster && boxMinDepth < out.casterMin) {
                out.casterMin = boxMinDepth;
            }
            return;
        }

        // Rare boundary-straddling fallback: scalar 12-edge clip + 4-ray slab + apex test
        pyrLocalMin = Infinity;
        pyrLocalMax = -Infinity;

        if (pyrCamX >= x0 && pyrCamX <= x1 && pyrCamY >= y0 && pyrCamY <= y1 && pyrCamZ >= z0 && pyrCamZ <= z1) {
            pyrLocalMin = 0;
        }

        clipEdgePrepared(planes, x0, y0, z0, x1, y0, z0);
        clipEdgePrepared(planes, x0, y1, z0, x1, y1, z0);
        clipEdgePrepared(planes, x0, y0, z1, x1, y0, z1);
        clipEdgePrepared(planes, x0, y1, z1, x1, y1, z1);

        clipEdgePrepared(planes, x0, y0, z0, x0, y1, z0);
        clipEdgePrepared(planes, x1, y0, z0, x1, y1, z0);
        clipEdgePrepared(planes, x0, y0, z1, x0, y1, z1);
        clipEdgePrepared(planes, x1, y0, z1, x1, y1, z1);

        clipEdgePrepared(planes, x0, y0, z0, x0, y0, z1);
        clipEdgePrepared(planes, x1, y0, z0, x1, y0, z1);
        clipEdgePrepared(planes, x0, y1, z0, x0, y1, z1);
        clipEdgePrepared(planes, x1, y1, z0, x1, y1, z1);

        for (let k = 0; k < 4; k++) {
            const cosVal = pyrRayCos[k];
            if (!(cosVal > 0)) {
                continue;
            }
            const rdx = pyrRayDirX[k];
            const rdy = pyrRayDirY[k];
            const rdz = pyrRayDirZ[k];

            let tEnter = 0;
            let tExit = Infinity;

            // X slab
            if (Math.abs(rdx) < 1e-12) {
                if (pyrCamX < x0 || pyrCamX > x1) {
                    continue;
                }
            } else {
                const invD = 1 / rdx;
                let t1 = (x0 - pyrCamX) * invD;
                let t2 = (x1 - pyrCamX) * invD;
                if (t1 > t2) {
                    const tmp = t1;
                    t1 = t2;
                    t2 = tmp;
                }
                if (t1 > tEnter) {
                    tEnter = t1;
                }
                if (t2 < tExit) {
                    tExit = t2;
                }
                if (tEnter > tExit) {
                    continue;
                }
            }

            // Y slab
            if (Math.abs(rdy) < 1e-12) {
                if (pyrCamY < y0 || pyrCamY > y1) {
                    continue;
                }
            } else {
                const invD = 1 / rdy;
                let t1 = (y0 - pyrCamY) * invD;
                let t2 = (y1 - pyrCamY) * invD;
                if (t1 > t2) {
                    const tmp = t1;
                    t1 = t2;
                    t2 = tmp;
                }
                if (t1 > tEnter) {
                    tEnter = t1;
                }
                if (t2 < tExit) {
                    tExit = t2;
                }
                if (tEnter > tExit) {
                    continue;
                }
            }

            // Z slab
            if (Math.abs(rdz) < 1e-12) {
                if (pyrCamZ < z0 || pyrCamZ > z1) {
                    continue;
                }
            } else {
                const invD = 1 / rdz;
                let t1 = (z0 - pyrCamZ) * invD;
                let t2 = (z1 - pyrCamZ) * invD;
                if (t1 > t2) {
                    const tmp = t1;
                    t1 = t2;
                    t2 = tmp;
                }
                if (t1 > tEnter) {
                    tEnter = t1;
                }
                if (t2 < tExit) {
                    tExit = t2;
                }
                if (tEnter > tExit) {
                    continue;
                }
            }

            const d1 = tExit * cosVal;
            if (d1 > 0) {
                const d0 = tEnter > 0 ? tEnter * cosVal : 0;
                if (d1 > pyrLocalMax) {
                    pyrLocalMax = d1;
                }
                if (d0 < pyrLocalMin) {
                    pyrLocalMin = d0;
                }
            }
        }

        if (pyrLocalMax > 0) {
            if (pyrLocalMax > out.sceneMax) {
                out.sceneMax = pyrLocalMax;
            }
            if (isCaster && pyrLocalMin < out.casterMin) {
                out.casterMin = pyrLocalMin;
            }
        }
    }

    /**
     * Compute the exact view-depth interval `[min, max]` of `AABB ∩ InfinitePyramid` across all provided boxes.
     * Returns `null` if no box intersects the infinite pyramid in front of the camera.
     */
    getCameraDistanceRangeFromBoxes(camera: PerspectiveCamera, boxes: Box3[]): { min: number; max: number } | null {
        this.preparePyramidDepthQuery(camera);
        pyrRangeScratch.casterMin = Infinity;
        pyrRangeScratch.sceneMax = -Infinity;
        for (let i = 0, l = boxes.length; i < l; i++) {
            this.accumulateBoxInPreparedPyramid(boxes[i], true, pyrRangeScratch);
        }
        if (pyrRangeScratch.sceneMax > 0 && Number.isFinite(pyrRangeScratch.casterMin)) {
            return { min: pyrRangeScratch.casterMin, max: pyrRangeScratch.sceneMax };
        }
        return null;
    }
}

export interface SpotShadowDistanceBounds {
    casterMin: number;
    sceneMax: number;
}

const FAR_CORNER_INDICES = [2, 3, 6, 7];
const tmpInverseMat4 = new Matrix4();
const pyrRayDirX = new Float64Array(4);
const pyrRayDirY = new Float64Array(4);
const pyrRayDirZ = new Float64Array(4);
const pyrRayCos = new Float64Array(4);
let pyrCamX = 0;
let pyrCamY = 0;
let pyrCamZ = 0;
let pyrBackX = 0;
let pyrBackY = 0;
let pyrBackZ = 1;
let pyrAbsBackX = 0;
let pyrAbsBackY = 0;
let pyrAbsBackZ = 1;
let pyrConeCosSq = 0;
let pyrConeSin = 1;
let pyrHasValidCone = false;
let pyrLocalMin = Infinity;
let pyrLocalMax = -Infinity;
const pyrRangeScratch: SpotShadowDistanceBounds = { casterMin: Infinity, sceneMax: -Infinity };

function clipEdgePrepared(
    planes: Plane[],
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
): void {
    let t0 = 0;
    let t1 = 1;

    for (let j = 0; j < 4; j++) {
        const p = planes[j];
        const da = p.normal.x * ax + p.normal.y * ay + p.normal.z * az + p.constant;
        const db = p.normal.x * bx + p.normal.y * by + p.normal.z * bz + p.constant;
        if (Number.isNaN(da) || Number.isNaN(db) || (da < 0 && db < 0)) {
            return;
        }
        if (da >= 0 && db >= 0) {
            continue;
        }
        const tCross = da / (da - db);
        if (da < 0) {
            if (tCross > t0) {
                t0 = tCross;
            }
        } else {
            if (tCross < t1) {
                t1 = tCross;
            }
        }
        if (t0 > t1) {
            return;
        }
    }

    const depthA = (pyrCamX - ax) * pyrBackX + (pyrCamY - ay) * pyrBackY + (pyrCamZ - az) * pyrBackZ;
    const depthB = (pyrCamX - bx) * pyrBackX + (pyrCamY - by) * pyrBackY + (pyrCamZ - bz) * pyrBackZ;
    const delta = depthB - depthA;
    const d0 = depthA + delta * t0;
    const d1 = depthA + delta * t1;
    const lo = d0 <= d1 ? d0 : d1;
    const hi = d0 <= d1 ? d1 : d0;
    if (hi > 0) {
        if (hi > pyrLocalMax) {
            pyrLocalMax = hi;
        }
        const loClamped = lo > 0 ? lo : 0;
        if (loClamped < pyrLocalMin) {
            pyrLocalMin = loClamped;
        }
    }
}

const tmpVec3 = new Vector3();
const tmpSphere = new Sphere();

const cameraPos = new Vector3();
const cameraDirection = new Vector3();
const dotVec = new Vector3();
const intersectPt = new Vector3();

const tmpMat4 = new Matrix4();
const pointTmp = new Vector3();

// pure line, no start or end
class Line {
    constant = new Vector3();
    direction = new Vector3();

    update(point1: Vector3, point2: Vector3) {
        this.constant.copy(point1);
        const length = this.direction.copy(point2).sub(this.constant).length();
        if (length < 0.0001) {
            return false;
        } else {
            this.direction.normalize();
        }
        return true;
    }

    // https://www.cnblogs.com/xiangtingshen/p/12329951.html

    static lineIntersect(line1: Line, line2: Line, point: Vector3) {
        const startPointSeg = new Vector3().copy(line2.constant).sub(line1.constant);
        const vecS1 = new Vector3().copy(line1.direction).cross(line2.direction);
        const vecS2 = new Vector3().copy(startPointSeg).cross(line2.direction);
        const num2 = vecS2.dot(vecS1) / vecS1.lengthSq();
        point.copy(line1.constant).add(line1.direction.clone().multiplyScalar(num2));
    }
}

const lineFace2Face = new Line();
const lineLine2Line = new Line();

const BOX_EDGE_PAIRS = [
    [
        [3, 7],
        [7, 4],
        [4, 0],
        [0, 3],
    ],
    [
        [0, 4],
        [4, 5],
        [5, 1],
        [1, 0],
    ],
    [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
    ],
    [
        [6, 2],
        [2, 1],
        [1, 5],
        [5, 6],
    ],
    [
        [2, 6],
        [6, 7],
        [7, 3],
        [3, 2],
    ],
    [
        [7, 6],
        [6, 5],
        [5, 4],
        [4, 7],
    ],
];

const FRUSTUM_EDGE_PAIRS = [
    [6, 2],
    [7, 3],
    [7, 6],
    [3, 2],
];

function isPointInsideFrustum(point: Vector3, frustum: Frustum) {
    let isInside = true;
    // ignore the near far plane for now
    for (let i = 0; i < 4; i++) {
        const dis = frustum.planes[i].distanceToPoint(point);
        // We set up the threshold value to -1 to prevent early culling
        if (isNaN(dis) || dis < -1) {
            isInside = false;
            break;
        }
    }
    return isInside;
}

function boxFrustumIntersect(
    frustumCorners: Vector3[],
    frustumPlanes: Plane[],
    boxCorners: Vector3[],
    boxPlanes: Plane[],
    box: Box3,
    frustum: Frustum,
    cameraPos: Vector3,
    points: Vector3[],
) {
    const pointsTmp: Vector3[] = [];
    for (let i = 0; i < boxPlanes.length; i++) {
        const boxPlane = boxPlanes[i];
        for (let j = 0; j < 4; j++) {
            const frustumPlane = frustumPlanes[j];
            // parallel
            if (Math.abs(dotVec.copy(boxPlane.normal).dot(frustumPlane.normal)) > 0.99999) {
                continue;
            } else {
                setupLine(i, boxPlane, frustumPlane, box);
                lineInterestBoxPlane(i, boxCorners, pointsTmp);
                lineInterestFrustumPlane(j, frustumCorners, cameraPos, pointsTmp);
            }
        }
    }
    for (let i = 0; i < pointsTmp.length; i++) {
        if (isPointInsideFrustum(pointsTmp[i], frustum) && box.containsPoint(pointsTmp[i])) {
            points.push(pointsTmp[i]);
        }
    }
}

function setupLine(i: number, boxPlane: Plane, frustumPlane: Plane, box: Box3) {
    lineFace2Face.direction
        .set(
            boxPlane.normal.y * frustumPlane.normal.z - boxPlane.normal.z * frustumPlane.normal.y,
            boxPlane.normal.z * frustumPlane.normal.x - boxPlane.normal.x * frustumPlane.normal.z,
            boxPlane.normal.x * frustumPlane.normal.y - boxPlane.normal.y * frustumPlane.normal.x,
        )
        .normalize();

    switch (i) {
        case 0:
            lineFace2Face.constant.x = box.min.x;
            lineFace2Face.constant.y = 0;
            lineFace2Face.constant.z =
                -(frustumPlane.normal.x * lineFace2Face.constant.x + frustumPlane.constant) / frustumPlane.normal.z;
            break;
        case 1:
            lineFace2Face.constant.y = box.min.y;
            lineFace2Face.constant.x = 0;
            lineFace2Face.constant.z =
                -(frustumPlane.normal.y * lineFace2Face.constant.y + frustumPlane.constant) / frustumPlane.normal.z;
            break;
        case 2:
            lineFace2Face.constant.z = box.min.z;
            lineFace2Face.constant.x = 0;
            lineFace2Face.constant.y =
                -(frustumPlane.normal.z * lineFace2Face.constant.z + frustumPlane.constant) / frustumPlane.normal.y;
            break;
        case 3:
            lineFace2Face.constant.x = box.max.x;
            lineFace2Face.constant.y = 0;
            lineFace2Face.constant.z =
                -(frustumPlane.normal.x * lineFace2Face.constant.x + frustumPlane.constant) / frustumPlane.normal.z;
            break;
        case 4:
            lineFace2Face.constant.y = box.max.y;
            lineFace2Face.constant.x = 0;
            lineFace2Face.constant.z =
                -(frustumPlane.normal.y * lineFace2Face.constant.y + frustumPlane.constant) / frustumPlane.normal.z;
            break;
        case 5:
            lineFace2Face.constant.z = box.max.z;
            lineFace2Face.constant.x = 0;
            lineFace2Face.constant.y =
                -(frustumPlane.normal.z * lineFace2Face.constant.z + frustumPlane.constant) / frustumPlane.normal.y;
            break;
    }
}

function lineInterestBoxPlane(i: number, boxCorners: Vector3[], points: Vector3[]) {
    const edgePairs = BOX_EDGE_PAIRS[i];
    for (let j = 0; j < edgePairs.length; j++) {
        const pt1 = boxCorners[edgePairs[j][0]];
        const pt2 = boxCorners[edgePairs[j][1]];
        // line too short or parallel, skip
        if (
            lineLine2Line.update(pt1, pt2) &&
            Math.abs(dotVec.copy(lineFace2Face.direction).dot(lineLine2Line.direction)) < 0.99999
        ) {
            Line.lineIntersect(lineFace2Face, lineLine2Line, intersectPt);
            points.push(intersectPt.clone());
        }
    }
}

function lineInterestFrustumPlane(i: number, frustumCorners: Vector3[], cameraPos: Vector3, pointsTmp: Vector3[]) {
    const edgePairs = FRUSTUM_EDGE_PAIRS[i];
    for (let j = 0; j < edgePairs.length; j++) {
        const pt1 = cameraPos;
        const pt2 = frustumCorners[edgePairs[j]];

        // line too short or parallel, skip
        if (
            lineLine2Line.update(pt1, pt2) &&
            Math.abs(dotVec.copy(lineFace2Face.direction).dot(lineLine2Line.direction)) < 0.99999
        ) {
            Line.lineIntersect(lineFace2Face, lineLine2Line, intersectPt);
            pointsTmp.push(intersectPt.clone());
        }
    }
}
