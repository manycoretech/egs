import { Mesh } from '../drawables/Mesh.js';
import type { Renderable } from './IRenderable.js';
import { GroundMaterial } from '../../elements/materials/mesh/GroundMaterial.js';
import { logger } from '../../utils/Logger.js';
import { BufferGeometry } from '../../elements/geometries/containers/BufferGeometry.js';
import { BufferAttribute } from '../../elements/attributes/BufferAttribute.js';
import type { IRenderer } from '../../renderer/IRenderer.js';
import { Vector3 } from '../../math/Vector3.js';
import { readonlyMath } from '../../math/Readonly.js';

const GROUND_DEFAULT_UP = new Vector3(0, 1, 0);

function createGroundGeometry(size: number, segments = 50): BufferGeometry {
    const geometry = new BufferGeometry();
    const halfSize = size / 2;
    const gridX = Math.floor(segments);
    const gridZ = Math.floor(segments);
    const gridX1 = gridX + 1;
    const gridZ1 = gridZ + 1;
    const segmentWidth = size / gridX;
    const segmentDepth = size / gridZ;

    const indices: number[] = [];
    const vertices: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    for (let iz = 0; iz < gridZ1; iz++) {
        const z = iz * segmentDepth - halfSize;
        for (let ix = 0; ix < gridX1; ix++) {
            const x = ix * segmentWidth - halfSize;
            vertices.push(x, 0, z);
            normals.push(0, 1, 0);
            uvs.push(ix / gridX, 1 - iz / gridZ);
        }
    }

    for (let iz = 0; iz < gridZ; iz++) {
        for (let ix = 0; ix < gridX; ix++) {
            const a = ix + gridX1 * iz;
            const b = ix + gridX1 * (iz + 1);
            const c = ix + 1 + gridX1 * (iz + 1);
            const d = ix + 1 + gridX1 * iz;

            indices.push(a, b, d);
            indices.push(b, c, d);
        }
    }

    geometry.setIndex(indices);
    geometry.addAttribute('position', new BufferAttribute(new Float32Array(vertices), 3));
    geometry.addAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
    geometry.addAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
    return geometry;
}

/**
 * This class is used to draw a grid-like ground.
 */
export class Ground implements Renderable {
    /**
     * The material of ground can be used to change style.
     */
    readonly material = new GroundMaterial();
    /**
     * Switch of drawing ground.
     */
    enabled = true;
    private _size: number = 1000;
    get size() {
        return this._size;
    }
    set size(v) {
        this._size = v;
        this.updateGeometry();
    }

    private groundMesh: Mesh;
    private geometry = createGroundGeometry(this.size, 50);

    constructor() {
        this.groundMesh = new Mesh(this.geometry, this.material);
        this.groundMesh.name = 'ground';
        this.groundMesh.up.copy(GROUND_DEFAULT_UP);
    }

    get up() {
        return this.groundMesh.up;
    }

    set up(up: Vector3) {
        if (!this.groundMesh.up.equals(up)) {
            this.groundMesh.quaternion.setFromUnitVectors(GROUND_DEFAULT_UP, up);
            const q = this.groundMesh.quaternion;
            this.material.quat = readonlyMath.vec4(-q.x, -q.y, -q.z, q.w);
            this.groundMesh.updateMatrix();
            this.groundMesh.updateMatrixWorld();
            this.groundMesh.up.copy(up);
        }
    }

    config(_: IRenderer) {
        return true;
    }

    private updateGeometry() {
        const prev = this.geometry;
        this.geometry = createGroundGeometry(this.size, 50);
        this.groundMesh.geometry = this.geometry;
        prev.destroy();
    }

    render(renderer: IRenderer): void {
        if (!this.enabled) {
            return;
        }
        const camera = renderer.getCurrentCamera();

        if (camera === null) {
            logger.unreachable('camera not set before in render ground');
            return;
        }
        this.groundMesh.modelViewMatrix.multiplyMatrices(camera.matrixWorldInverse, this.groundMesh.matrixWorld);
        this.groundMesh.normalMatrix.getNormalMatrix(this.groundMesh.modelViewMatrix);
        renderer.renderDrawcall(this.groundMesh.geometry, this.material, this.groundMesh, null);
    }

    destroy() {
        this.groundMesh.destroyAllResourcesOwned();
    }
}
