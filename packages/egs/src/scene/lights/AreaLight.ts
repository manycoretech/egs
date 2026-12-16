import { SourceTexture } from '../../elements/textures/SourceTexture.js';
import { TextureDimension, TextureFormat, TextureViewDimension } from '../../elements/textures/types.js';
import type { WGLProgram } from '../../renderer/webgl/WGLProgram.js';
import { singleton } from '../../utils/Utils.js';
import { Light } from './Light.js';
import { ContentBridge } from '../../ContentAPI.js';
import ltc1 from './data1.ltc.js';
import ltc2 from './data2.ltc.js';

const createLUT1 = singleton(() =>
    new SourceTexture(TextureDimension.D2, TextureViewDimension.D2, TextureFormat.Rgba32Float, 64, 64, 1, false, false)
        .configAsDataTexture()
        .configDoubleLinear()
        .setLevelData(new Float32Array(ltc1), 0),
);

const createLUT2 = singleton(() =>
    new SourceTexture(TextureDimension.D2, TextureViewDimension.D2, TextureFormat.Rgba32Float, 64, 64, 1, false, false)
        .configAsDataTexture()
        .configDoubleLinear()
        .setLevelData(new Float32Array(ltc2), 0),
);

export class AreaLight extends Light {
    /**
     * The type of this Object3D.
     */
    type = 'AreaLight';
    constructor(color: number | string, intensity: number) {
        super(color, intensity);
        initLtc();
    }
    static get ltc_1_texture() {
        return createLUT1();
    }
    static get ltc_2_texture() {
        return createLUT2();
    }
    /**
     * The name of instance's class.
     */
    className() {
        return 'AreaLight';
    }

    static updateLTCUniform(program: WGLProgram) {
        program.setTexture2D('ltc_1', AreaLight.ltc_1_texture);
        program.setTexture2D('ltc_2', AreaLight.ltc_2_texture);
    }
}

let ltcInitialized = false;

export function initLtc() {
    if (!ltcInitialized) {
        ContentBridge.init_ltc(AreaLight.ltc_1_texture, AreaLight.ltc_2_texture);
        ltcInitialized = true;
    }
}
