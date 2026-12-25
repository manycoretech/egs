import { RefCountMap } from '../../../utils/RefCountMap.js';
import type { PopMesh } from '../../drawables/PopMesh.js';
import type { Nullable } from '../../../utils/Utils.js';
import type { MergedMeshPhongMaterial } from '../../../elements/materials/mesh/MergedMeshPhongMaterial.js';
import type { PopBufferGeometry } from '../../../elements/geometries/containers/PopBufferGeometry.js';
import type { MeshPhongMaterial } from '../../../elements/materials/mesh/MeshPhongMaterial.js';
import { PopMeshMerger } from './PopMeshMerger.js';
import type { Color } from '../../../math/Color.js';
import type { Matrix3 } from '../../../math/Matrix3.js';
import type { Texture2D } from '../../../elements/textures/Texture2D.js';
import type { TextureV2 } from '../../../elements/textures/TextureV2.js';

const merger = new PopMeshMerger<Texture2D | TextureV2>();
function mergePopMesh<T extends Texture2D | TextureV2>(mesh: PopMesh<T>): Nullable<MergedMeshData<T>> {
    const mergeResult = merger.merge([mesh]);
    if (mergeResult === null) {
        return null;
    }
    const result = mergeResult[0];
    return {
        geometry: result.geometry,
        material: result.getMaterials() as MergedMeshPhongMaterial<T>[],
    };
}

export interface MergedMeshData<T extends Texture2D | TextureV2 = Texture2D> {
    geometry: PopBufferGeometry;
    material: MergedMeshPhongMaterial<T>[];
}

export class PopMeshMergeManager {
    private _enabled: boolean = false;
    checkMap: RefCountMap<string, MergedMeshData<any>> = new RefCountMap(); // map to merged mesh;

    constructor() {
        this.checkMap.onValueRemove = combine => {
            combine.geometry.destroy();
            combine.geometry.removeAndDestroyAttribute('position');
            combine.geometry.removeAndDestroyAttribute('normal');
            combine.geometry.removeAndDestroyAttribute('map_index');
            combine.geometry.removeAndDestroyAttribute('uv');
            combine.geometry.index?.destroy();
            combine.material.forEach((m: MergedMeshPhongMaterial<Texture2D | TextureV2>) => {
                m.destroy();
                m.dataTexture.destroy();
            });
        };
    }

    get enabled() {
        return this._enabled;
    }

    set enabled(value: boolean) {
        this._enabled = value;
        if (!value) {
            this.clear();
        }
    }

    private calculateKey<T extends Texture2D | TextureV2>(popMesh: PopMesh<T>) {
        function getSingleMatKey(m: MeshPhongMaterial<T>) {
            return [
                m.side,
                m.transparent,
                m.opacity,
                m.polygonOffset,
                m.polygonOffsetFactor,
                m.polygonOffsetUnits,
                m.blending,
                m.blendDst,
                m.blendDstAlpha,
                m.blendEquation,
                m.blendEquationAlpha,
                m.blendSrc,
                m.blendSrcAlpha,
                m.depthFunc,
                m.depthTest,
                m.depthWrite,
                m.colorWrite,
                (m.color as any as Color).getSerializeData(),
                (m.specular as any as Color).getSerializeData(),
                m.shininess,
                m.specularStrength,
                ...(m.texture ? [m.texture.uuid, (m.uvTransform as any as Matrix3).getSerializeData()] : []),
            ].join('-');
        }

        return popMesh.geometry.uuid + '|' + popMesh.getMaterials().map(getSingleMatKey).join('|');
    }

    private shouldMerge<T extends Texture2D | TextureV2>(mesh: PopMesh<T>): boolean {
        if (!mesh.scene) {
            return false;
        }
        if (mesh.geometry.getGroups().length <= 1) {
            return false;
        }
        if (this.hasAnyComponent(mesh)) {
            return false;
        }

        if (this.hasPolygonOffset(mesh) && !this.checkMaterialsPolygonOffset(mesh)) {
            return false;
        }

        if (mesh.getMaterials().some(m => !m.visible)) {
            return false;
        }

        if (mesh.getMaterials().some(m => m.isOpacityTexUseIndependentUv)) {
            return false;
        }
        return true;
    }

    private hasAnyComponent<T extends Texture2D | TextureV2>(mesh: PopMesh<T>): boolean {
        let has = false;
        mesh.forEachMaterial(m => (has = has || m.getComponents().length > 0));
        return has;
    }

    private hasPolygonOffset<T extends Texture2D | TextureV2>(mesh: PopMesh<T>): boolean {
        let has = false;
        mesh.forEachMaterial(m => (has = has || m.polygonOffset));
        return has;
    }

    /**
     * verify the material array of input mesh have same polygonOffset value;
     * @param mesh PopMesh
     * @returns
     */
    private checkMaterialsPolygonOffset<T extends Texture2D | TextureV2>(mesh: PopMesh<T>) {
        // every value must be the same as material[0]'s.
        const baseOffsetFactor = mesh.getMaterials()[0].polygonOffsetFactor;
        const baseOffsetUnits = mesh.getMaterials()[0].polygonOffsetUnits;
        const meshMaterials = mesh.getMaterials();
        for (let i = 1; i < meshMaterials.length; i++) {
            if (
                meshMaterials[i].polygonOffsetFactor !== baseOffsetFactor ||
                meshMaterials[i].polygonOffsetUnits !== baseOffsetUnits ||
                meshMaterials[i].polygonOffset === false
            ) {
                return false;
            }
        }
        return true;
    }

    release<T extends Texture2D | TextureV2>(mesh: PopMesh<T>): void {
        if (mesh.popMergeCacheKey !== null) {
            this.checkMap.delete(mesh.popMergeCacheKey);
            mesh.popMergeCacheKey = null;
        }
    }

    merge<T extends Texture2D | TextureV2>(mesh: PopMesh<T>): Nullable<MergedMeshData<T>> {
        if (!this.enabled || !this.shouldMerge(mesh)) {
            this.release(mesh);
            return null;
        }

        const key = this.calculateKey(mesh);
        if (mesh.popMergeCacheKey === key) {
            const existing = this.checkMap.getValue(key);
            if (existing) {
                return existing;
            }
        }

        this.release(mesh);

        const preCreated = this.checkMap.getValue(key);
        if (preCreated) {
            this.checkMap.add(key, preCreated);
            mesh.popMergeCacheKey = key;
            return preCreated;
        }

        const newCreated = mergePopMesh(mesh);
        if (!newCreated) {
            return null;
        }
        this.checkMap.add(key, newCreated);
        mesh.popMergeCacheKey = key;
        return newCreated;
    }

    clear(): void {
        this.checkMap.clear();
    }
}
