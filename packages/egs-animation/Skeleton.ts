import {
    type Object3D,
    Matrix4,
    SourceTexture,
    TextureDimension,
    TextureFormat,
    TextureViewDimension,
    _Math,
    __INTERNAL__,
    type Material,
    type SkinnedMesh,
    type Texture2D,
} from '@qunhe/egs';

import Object3DChangeEvent = __INTERNAL__.Object3DChangeEvent;

const tempMat = new Matrix4();

/**
 * A special class used by {@link SkinnedMesh} containing an array of bones.
 */
export class Skeleton {
    private bones: Object3D[]; // index 0 is root node
    private boneInverses: Matrix4[];

    private boneMatrices: Float32Array;
    private boneTexture: SourceTexture;
    private needUpdate = true;

    get texture(): SourceTexture {
        return this.boneTexture;
    }

    get rootBone() {
        return this.bones[0];
    }

    constructor(bones: Object3D[], boneInverses: Matrix4[]) {
        this.bones = bones;
        this.boneInverses = boneInverses;

        bones[0].updateMatrixWorld();

        // calculate inverse bone matrices if necessary
        if (bones.length !== boneInverses.length) {
            for (let i = 0; i < bones.length; i++) {
                this.boneInverses[i] = new Matrix4().getInverse(bones[i].matrixWorld);
            }
        }

        /**
         * layout (1 matrix = 4 pixels)
         *      RGBA RGBA RGBA RGBA (=> column1, column2, column3, column4)
         * with 8x8   pixel texture max   16 bones * 4 pixels = (8 * 8)
         *      16x16 pixel texture max   64 bones * 4 pixels = (16 * 16)
         *      32x32 pixel texture max  256 bones * 4 pixels = (32 * 32)
         *      64x64 pixel texture max 1024 bones * 4 pixels = (64 * 64)
         */
        const size = Math.max(_Math.ceilPowerOfTwo(Math.sqrt(bones.length * 4)), 4);
        this.boneMatrices = new Float32Array(size * size * 4);

        for (let i = 0; i < bones.length; i++) {
            const matrix = bones[i].matrixWorld;
            tempMat.multiplyMatrices(matrix, boneInverses[i]);
            tempMat.toArray(this.boneMatrices as any as number[], i * 16);
        }

        this.boneTexture = new SourceTexture(
            TextureDimension.D2,
            TextureViewDimension.D2,
            TextureFormat.Rgba32Float,
            size,
            size,
            1,
            false,
            false,
        )
            .configAsDataTexture()
            .setLevelData(this.boneMatrices, 0);

        for (let i = 0; i < bones.length; i++) {
            const bone = bones[i];
            bone.on(Object3DChangeEvent, this.onBoneUpdate);
        }
    }

    private onBoneUpdate = () => {
        this.needUpdate = true;
    };

    /**
     * Update animation and sync bone matrix texture
     */
    update(_isWASM: boolean = false) {
        const { bones, boneInverses, boneMatrices } = this;
        bones[0].updateMatrixWorld();

        const needUpdate = this.needUpdate;
        if (needUpdate) {
            this.needUpdate = false;
            for (let i = 0; i < bones.length; i++) {
                const matrix = bones[i].matrixWorld;
                tempMat.multiplyMatrices(matrix, boneInverses[i]);
                tempMat.toArray(boneMatrices as any as number[], i * 16);
            }
            this.boneTexture.setLevelData(new Float32Array(this.boneMatrices.buffer), 0);
        }
        return needUpdate;
    }
}

/**
 * A special interface used for bound {@link SkinnedMesh}
 */
export interface ISkinnedMesh<
    M extends Material = Material,
    T extends SourceTexture | Texture2D = Texture2D,
> extends SkinnedMesh<M, T> {
    skeleton?: Skeleton;
}
