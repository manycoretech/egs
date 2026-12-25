import type { IndexBufferAttribute } from '../../../elements/geometries/containers/BufferGeometry.js';
import { BufferAttribute } from '../../../elements/attributes/BufferAttribute.js';
import { Vector3 } from '../../../math/Vector3.js';
import { Vector2 } from '../../../math/Vector2.js';
import type { PopBufferGeometry } from '../../../elements/geometries/containers/PopBufferGeometry.js';
import type { MeshPhongMaterial } from '../../../elements/materials/mesh/MeshPhongMaterial.js';
import type { Texture2D } from '../../../elements/textures/Texture2D.js';
import type { TextureV2 } from '../../../elements/textures/TextureV2.js';

// indexValue => materialIndex
let usedMap = new Uint16Array(10000);
let expandIndexMap = new Uint32Array(1000);

const vx = new Vector3();
const vn = new Vector3();
const vt = new Vector2();

export function expandAttributeBySharedIndex(geometry: PopBufferGeometry):
    | undefined
    | {
          index: IndexBufferAttribute;
          position: BufferAttribute;
          normal: BufferAttribute;
          uv: BufferAttribute;
      } {
    const groups = geometry.getGroups();
    const index = geometry.index;
    const position = geometry.position;
    const normal = geometry.getAttribute('normal')!;
    const texcoord = geometry.getAttribute('uv')!;

    if (usedMap === undefined || usedMap.length < position.count) {
        usedMap = new Uint16Array(position.count);
    }

    usedMap.fill(0);
    expandIndexMap.fill(0);

    let sharedCount = 0;

    for (let i = 0; i < groups.length; ++i) {
        const group = groups[i];
        for (let j = 0; j < group.count; ++j) {
            const indexPointer = group.start + j;
            const indexValue = index.array[indexPointer];
            const usedMapPointer = indexValue;
            const materialIndex = usedMap[usedMapPointer];
            const groupMaterialIndex = group.materialIndex + 1;

            if (materialIndex === 0) {
                usedMap[usedMapPointer] = groupMaterialIndex;
                continue;
            }

            if (materialIndex !== groupMaterialIndex) {
                const expandIndexPointer = sharedCount * 2;

                if (expandIndexPointer > expandIndexMap.length) {
                    const newExpandIndexMap = new Uint32Array(Math.ceil(expandIndexMap.length * 1.8));
                    newExpandIndexMap.set(expandIndexMap);
                    expandIndexMap = newExpandIndexMap;
                }

                expandIndexMap[expandIndexPointer] = indexPointer;
                expandIndexMap[expandIndexPointer + 1] = indexValue;
                ++sharedCount;
            }
        }
    }

    if (sharedCount === 0) {
        return;
    }

    const newPosition = new Float32Array((position.count + sharedCount) * 3);
    newPosition.set(position.array);
    const newNormal = new Float32Array((normal.count + sharedCount) * 3);
    newNormal.set(normal.array);
    const newUv = new Float32Array((texcoord.count + sharedCount) * 2);
    newUv.set(texcoord.array);
    const newIndex = index.array.slice();

    let appendIndex = position.count;
    for (let i = 0; i < sharedCount; ++i) {
        const pointer = i * 2;
        const indexPointer = expandIndexMap[pointer];
        const indexValue = expandIndexMap[pointer + 1];

        vx.fromArray(newPosition, indexValue * 3).toArray(newPosition as any, appendIndex * 3);
        vn.fromArray(newNormal, indexValue * 3).toArray(newNormal as any, appendIndex * 3);
        vt.fromArray(newUv, indexValue * 2).toArray(newUv as any, appendIndex * 2);

        newIndex[indexPointer] = appendIndex++;
    }

    return {
        index: new BufferAttribute(newIndex, 1),
        position: new BufferAttribute(newPosition, 3),
        normal: new BufferAttribute(newNormal, 3),
        uv: new BufferAttribute(newUv, 2),
    };
}

function isIdentityMatrix3(e: ArrayLike<number>): boolean {
    return (
        e[0] === 1 &&
        e[1] === 0 &&
        e[2] === 0 &&
        e[3] === 0 &&
        e[4] === 1 &&
        e[5] === 0 &&
        e[6] === 0 &&
        e[7] === 0 &&
        e[8] === 1
    );
}

export function generateTransformedUVAttribute<T extends Texture2D | TextureV2>(
    geometry: PopBufferGeometry,
    materials: ReadonlyArray<MeshPhongMaterial<T>>,
): Float32Array | null {
    const groups = geometry.getGroups();
    let needTransform = false;
    for (let i = 0; i < groups.length; ++i) {
        const material = materials[groups[i].materialIndex];
        if (material && material.texture !== null && !isIdentityMatrix3(material.uvTransform.elements)) {
            needTransform = true;
            break;
        }
    }

    if (!needTransform) {
        return null;
    }

    const originalUVs = geometry.uv.array as Float32Array;
    const indexArray = geometry.index.array;
    const newUVs = new Float32Array(originalUVs);
    const transformed = new Uint8Array(originalUVs.length >>> 1);
    const uvStride = 2;

    for (let i = 0; i < groups.length; ++i) {
        const group = groups[i];
        const material = materials[group.materialIndex];
        if (!material || material.texture === null || isIdentityMatrix3(material.uvTransform.elements)) {
            continue;
        }

        const e = material.uvTransform.elements;
        for (let j = 0; j < group.count; ++j) {
            const vertexIndex = indexArray[group.start + j];
            if (transformed[vertexIndex] !== 0) {
                continue;
            }
            transformed[vertexIndex] = 1;

            const offset = vertexIndex * uvStride;
            const u = originalUVs[offset];
            const v = originalUVs[offset + 1];

            newUVs[offset] = e[0] * u + e[3] * v + e[6];
            newUVs[offset + 1] = e[1] * u + e[4] * v + e[7];
        }
    }

    return newUVs;
}
