import {
    type ShaderBuilder,
    ShaderExtensionTypes,
    ShaderVaryingTypes,
    ShaderInjectionTypes,
} from '../../../renderer/shader/builders/ShaderBuilder.js';
import type { WGLProgram } from '../../../renderer/webgl/WGLProgram.js';
import { WebGLShaderDataType } from '../../../renderer/webgl/WGLConstants.js';
import { createShaderBlock } from '../../../renderer/shader/builders/ShaderBlock.js';
import { BuiltInUniformTypes } from '../../../renderer/RenderState/BuiltInUniforms.js';
import { Side } from '../../../utils/Constants.js';
import { getDevicePixelRatio } from '../../../engine/RenderEngine.js';
import type { ShaderComponentRegistry } from '../../../scene/ShaderComponentRegistry.js';
import { readonlyMath } from '../../../math/Readonly.js';
import { materialProperty, ContentBridge } from '../../../ContentAPI.js';
import { SceneMaterial } from '../base/index.js';
import { ShaderBlockPool } from '../../../renderer/shader/builders/ShaderBlockPool.js';

export class GroundMaterial extends SceneMaterial {
    @materialProperty()
    groundColor = readonlyMath.color(0.7, 0.7, 0.7); // Ground floor's color
    @materialProperty()
    quat = readonlyMath.vec4(0, 0, 0, 1);
    @materialProperty()
    private _isGroundColorEnabled: number = 0; // isGround floor color enabled
    get isGroundColorEnabled() {
        return this._isGroundColorEnabled > 0;
    }
    set isGroundColorEnabled(v: boolean) {
        this._isGroundColorEnabled = v ? 1 : 0;
    }
    @materialProperty()
    groundIntensity = 1.5; // ground intensity

    @materialProperty()
    gridGapSizeA = 0.5; // Tile A's gap size
    @materialProperty()
    offsetA = readonlyMath.vec2(0, 0); // Tile A's offset
    @materialProperty()
    colorA = readonlyMath.color(1.0, 1.0, 1.0); // Tile A's color
    private _lineWidthA = 1;
    private lineFactorA = 1; // not expose, for precomputing, related for linewidth
    get lineWidthA() {
        return this._lineWidthA;
    }
    set lineWidthA(v) {
        this._lineWidthA = v;
        this.lineFactorA = 2 / (v * this.scaledDeviceRatio);
        ContentBridge.materialSetProperty(this, 'lineFactorA', this.lineFactorA);
    }

    @materialProperty()
    gridGapSizeB = 5; // Tile B's gap size
    @materialProperty()
    offsetB = readonlyMath.vec2(0, 0); // Tile B's offset
    @materialProperty()
    colorB = readonlyMath.color(1.0, 1.0, 1.0); // Tile B's color
    private _lineWidthB = 1;
    private lineFactorB = 1; // not expose, for precomputing, related for linewidth
    get lineWidthB() {
        return this._lineWidthB;
    }
    set lineWidthB(v) {
        this._lineWidthB = v;
        this.lineFactorB = 2 / (v * this.scaledDeviceRatio);
        ContentBridge.materialSetProperty(this, 'lineFactorB', this.lineFactorB);
    }
    className() {
        return 'GroundMaterial';
    }

    constructor() {
        super();
        this.lineWidthA = 2;
        this.lineWidthB = 3;
        this.side = Side.DoubleSide;
        this.depthWrite = false;
        this.depthTest = false;
        this.transparent = true;
    }

    copy() {
        return this;
    }

    clone() {
        return new GroundMaterial();
    }

    private get scaledDeviceRatio(): number {
        return 1 + (getDevicePixelRatio() - 1) * 0.5;
    }

    extendShaderShading(builder: ShaderBuilder, _: ShaderComponentRegistry) {
        builder
            .addExtension(ShaderExtensionTypes.derivatives)
            .addUniform('gridGapSizeA', WebGLShaderDataType.Float)
            .addUniform('offsetA', WebGLShaderDataType.Vec2)
            .addUniform('colorA', WebGLShaderDataType.Vec3)
            .addUniform('gridGapSizeB', WebGLShaderDataType.Float)
            .addUniform('offsetB', WebGLShaderDataType.Vec2)
            .addUniform('colorB', WebGLShaderDataType.Vec3)
            .addUniform('groundIntensity', WebGLShaderDataType.Float)
            .addUniform('lineFactorA', WebGLShaderDataType.Float)
            .addUniform('lineFactorB', WebGLShaderDataType.Float)
            .addUniform('groundColor', WebGLShaderDataType.Vec3)
            .addUniform('groundColorEnabled', WebGLShaderDataType.Float)
            .addUniform('groundRotation', WebGLShaderDataType.Vec4)
            .addGlobalUniform(BuiltInUniformTypes.cameraPosition)
            .addVarying(ShaderVaryingTypes.worldPosition)
            .addFragment(ShaderBlockPool.QuaternionFunctions)
            .addFragment(GroundFrag)
            .inject(
                ShaderInjectionTypes.gl_FragColor,
                `
            vec3 viewPosition = applyQuat(groundRotation, vWorldPosition);
            vec3 localCameraPos = applyQuat(groundRotation, cameraPosition);
            float worldDepth = max(length(vWorldPosition - cameraPosition), 0.000001);
            vec4 gridA = vec4(colorA, grid(viewPosition, gridGapSizeA, offsetA, lineFactorA, localCameraPos.y, worldDepth));
            vec4 gridB = vec4(colorB, grid(viewPosition, gridGapSizeB, offsetB, lineFactorB, localCameraPos.y, worldDepth));
            vec4 gridColor = mixColorByOpacity(gridA, gridB);
            vec4 res1 = mixColorByOpacity(gridColor, ground(viewPosition, gridGapSizeA, groundIntensity, localCameraPos.y, worldDepth));
            vec4 res2 = gridColor * gridColor.w + vec4(groundColor, 1.0) * (1.0 - gridColor.w);
            gl_FragColor = res1 * (1.0 - groundColorEnabled) + res2 * groundColorEnabled;
            `,
            );
    }

    updateShadingUniforms(program: WGLProgram) {
        program.setUniform('gridGapSizeA', this.gridGapSizeA);
        program.setUniform('offsetA', this.offsetA);
        program.setUniform('colorA', this.colorA);
        program.setUniform('gridGapSizeB', this.gridGapSizeB);
        program.setUniform('offsetB', this.offsetB);
        program.setUniform('colorB', this.colorB);

        program.setUniform('groundIntensity', this.groundIntensity);
        program.setUniform('lineFactorA', this.lineFactorA);
        program.setUniform('lineFactorB', this.lineFactorB);
        program.setUniform('groundColor', this.groundColor);
        program.setUniform('groundRotation', this.quat);
        program.setUniform('groundColorEnabled', this.isGroundColorEnabled ? 1.0 : 0.0);
    }
}

const GroundFrag = createShaderBlock(`
float grid(vec3 viewPosition, float gridGapSize, vec2 offset, float lineFactor, float localCameraHeight, float worldDepth) {
    float safeGap = max(gridGapSize, 0.000001);
    vec2 groundCoord = vec2(viewPosition.x, -viewPosition.z);
    vec2 coord = groundCoord + offset + vec2(0.8 * safeGap);
    float fogAngleFactor = max(abs(localCameraHeight) / worldDepth, 0.000001);
    vec2 coordDeriv = max(fwidth(coord), vec2(0.00000001));
    vec2 gridVal = lineFactor * abs(fract(coord / safeGap) * safeGap - 0.8 * safeGap) / coordDeriv;
    float line = min(gridVal.x, gridVal.y);
    float dense = sqrt(tan(45.0 / 500.0 * 3.14159265 / 180.0) * worldDepth / (safeGap * fogAngleFactor));
    float fogFactor = 1.0 - dense;
    float weight = 1.0 - min(line, 1.0);
    return clamp(weight * fogFactor, 0.0, 1.0);
}

float rand(vec2 n) {
    return fract(sin(dot(n, vec2(12.9898, 4.1414))) * 43758.5453);
}

float noise(vec2 p) {
    vec2 ip = mod(floor(p), 4096.0);
    vec2 ip1 = mod(ip + vec2(1.0, 1.0), 4096.0);
    vec2 u = fract(p);
    u = u * u * (3.0 - 2.0 * u);
    float a = rand(ip);
    float b = rand(vec2(ip1.x, ip.y));
    float c = rand(vec2(ip.x, ip1.y));
    float d = rand(ip1);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec4 ground(vec3 viewPosition, float gapSizeA, float intensity, float localCameraHeight, float worldDepth) {
    float gridScale = max(gapSizeA, 0.000001) / 500.0;
    float baseFreq = 0.2 / gridScale;
    vec2 groundCoord = vec2(viewPosition.x, -viewPosition.z);
    vec2 deriv = fwidth(groundCoord) * baseFreq;
    float cellPerPx = max(max(deriv.x, deriv.y), 0.00000001);
    float lod = clamp(-log2(cellPerPx * 2.0) / 3.0, 0.0, 6.0);
    float lodFloor = floor(lod);
    float lodFract = lod - lodFloor;
    float freq0 = baseFreq * exp2(lodFloor * 3.0);
    float freq1 = freq0 * 8.0;
    float n = mix(noise(groundCoord * freq0), noise(groundCoord * freq1), lodFract);
    float heightScale = clamp(abs(localCameraHeight) / 500.0, 0.000001, 1.0);
    float fadeScale = min(gridScale, heightScale);
    float opacity = 1.0 - smoothstep(300.0 * fadeScale, 30000.0 * fadeScale, worldDepth);
    float grain = 1.0 - n * 0.5 * opacity;
    return vec4(vec3(grain), opacity * 0.1 * intensity * step(0.0, localCameraHeight));
}

vec4 mixColorByOpacity(vec4 colorA, vec4 colorB) {
    return vec4(mix(colorA.xyz, colorB.xyz, step(colorA.w, colorB.w)), max(colorA.w, colorB.w));
}`);
