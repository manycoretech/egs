# EGS 发布说明 Release Notes

## DEV

1. 优化
    - 优化 `SkinnedMesh` 射线拾取精度与性能：改为基于 `3×4` 仿射逆变换的骨骼有向包围盒（OBB）求交并复用拾取临时对象，同时在生成骨骼子包围盒时按顶点总权重的 `5%` 过滤跨关节微小过渡权重
    - 改进typescript@7.1兼容性
    - 替换 `Color.hex2string` 与 `Color.string2hex` 中已废弃的 `String.prototype.substr` 调用
    - 移除 `ContentAPI.setEnablePhysicalShading` 内部桥接接口，并将 `RenderEngine.enablePhysicalShading` 改为无操作（始终返回 `false`）
    - 优化 `PopMeshMerger` 合并性能：支持同批次内重复贴图槽位复用，并在材质 `uvTransform` 为单位矩阵时跳过 UV 拷贝与变换
2. 修复
    - 修复 `PopMeshMergeManager` 在 `PopMesh` 移出场景或关闭合并时未释放合并缓存以及销毁合并几何体时遗漏 `position` / `normal` VBO 导致的显存泄漏问题，并补齐材质缓存 Key 中的高光、深度与颜色写入状态
    - 修复 `PopMeshMerger` 第 8 张贴图提前切组、`earlyReturn` 误按材质数而非几何 Group 数判定，以及多 Group 共用同一带贴图材质时遗漏后续 Group UV 变换的问题

## 1.2.107

1. 修复
    - 修复 `Matrix4.lookAt` 在 `up` 与视线反方向共线且同向时相机右轴与上轴翻转 180° 的问题

## 1.2.106

1. 优化
    - 标记废弃旧材质与旧贴图类型
    - 补全 `Object3D` 子类的 `type` 与 `className` 定义
    - 将 `Background` 与 `Ground` 内部几何及 Shader 的默认基准 `UP` 调整为 `+Y`
    - 将 `PlanarShadow` 底层默认 `up` 设为 `+Y`，`Forward.planarShadow`（及 `effects.planarShadow`）新增独立 `up` 配置（由 `ForwardPlugin` 初始化为 `+Z`），支持任意 `up` 方向下的平面阴影投射与地面接收判定
    - 将 `Ground` / `GroundMaterial` 底层默认尺寸调整为米级（`size = 1000`、`gridGapSizeA = 0.5`、`gridGapSizeB = 5`），由 `BackgroundPlugin` 初始化为毫米级以保持兼容
    - 将 `SSAOPassMaterial` 硬编码的毫米缩放改为可配置 `unitScale` 属性（底层默认 `1.0` 米，由 `AOPlugin` 初始化为 `0.001` 并在 `AO.unitScale` / `effects.ao.unitScale` 暴露）
    - 将时序阴影抖动状态重构为按 `PostPipeline` 隔离的管线级实例状态，废弃 `Shadow` 静态属性 `_IN_TEMPORAL`、`ENABLE_TEMPORAL_EFFECT` 与 `JITTER_SIZE`（请改用 `ShadowMap` / `viewer.config.effects.shadow` 配置）
    - 在启用 `PipelineContentAPIForRenderingAndFilteringEnabled` 时，使 `RenderProxyManager.generateDrawableList` 与 `generateOverlayDrawableList` 提前返回，避免冗余的 JS 侧提取逻辑
2. 修复
    - 修复材质构造时泛型贴图类型的自动推导问题
    - 修复任意 `up` 方向下背景（天空、预烘焙 `SkyMap`、全景图、渐变）与地面网格的朝向异常
    - 修复正交相机下地面网格衰减异常、网格 `offset` 偏移未生效及米级小尺度场景下地面噪点过大的问题
    - 修复 `EnvMapIBLShaderComponent` 在 `Equirec` 全景采样模式下的水平方位角镜像反转问题
    - 修复 `SpotShadow.isAutoComputeNearFar` 硬编码 `z = 0` 平面及毫米级近远裁面常量导致 `+Y` / 米级小尺度场景阴影截断与失真的问题
    - 修复 `Object3D.up` 遮蔽 `SpotLight.up` 导致修改聚光灯 `up` 无法触发 WASM 同步的问题，并补齐 `WatchedVector3.copy` 变更通知
    - 修复 `Matrix4.lookAt` 在零向量或非单位共线 `up` 下的退化问题
    - 修复 `PerspectiveCamera.isTwoPointPerspectiveViewEnabled` 硬编码 `+Z` 轴的问题，改为动态跟随相机 `up` 方向

## 1.2.105

1. 优化
    - 修复部分类型缺失
    - 内部全面替换SourceTexture

## 1.2.104

1. 优化
    - 移除 setSortSplats 接口用 setSplatSorter 替换，用以支持扩展性

## 1.2.103

1. 优化
    - WebGL 高斯排序复用同源点的中心数据，仅回读变化区间。
    - WebGL2 渲染时提前剔除完全位于屏幕外的高斯点，减少协方差纹理读取和投影计算。
2. **<font color="red">Breaking Changes</font>**
    - 移除 `Splat.stream` 和 `Splat.readback()`

## 1.2.102

1. 优化
    - WebGL 高斯排序复用点中心数据减少回读次数，让排序和索引上传并行。
2. **<font color="red">Breaking Changes</font>**
    - 删除`Splatting.sort.highPrecisionEnabled`，排序统一使用 24 位深度键和 WebGPU 版本一致。

## 1.2.101

1. 新功能
    - 新增径向排序配置`Splatting.sort.radial`，默认关闭。
    - 新增重构版本的`Splatting.pack.repackEnabled`，默认关闭。
2. 优化
    - WebGL高精度排序改用和 webgpu 一致的24位稳定排序，优化大场景排序、分块回读与上传，减少主线程停顿。
    - 复用排序纹理，优化纹理寻址和预计算更新。
3. 修复
    - 改进高斯投影协方差与透明度裁剪计算。
    - 修复WebGPU后端排序配置变更未触发重绘的问题。

## 1.2.100

1. 修复
    - 修复WebGPU后端Splat自身及父节点的平移、旋转和缩放未生效的问题。

## 1.2.99

1. 新功能
    - `Splat`新增`stream`状态与`readback()`，支持仅在GPU保留编码源数据，并按需恢复CPU数据以供编辑、导出和GPU资源重建；未回读的数据在资源释放或设备丢失后需要重新加载。
    - 新增`detailCullingAlphaEnabled`，默认关闭；开启后在细节剔除中计入高斯透明度，WebGL与WebGPU使用相同配置。
2. 修复
    - `SourceTexture.syncAllLevels()`同步WebGL纹理脏标记，确保回读后原位修改的CPU数据重新上传。
    - 处理回读期间释放资源及并发回读，避免过期结果恢复已释放的源数据。
3. **<font color="red">Breaking Changes</font>**
    - 移除`Splatting.raster.normalizedFalloff`配置及对应材质、渲染参数，高斯衰减统一使用归一化的`fastExp`公式。

## 1.2.98

1. 新功能
    - 支持 3DGS WebGPU 渲染，通过`@qunhe/egs-wasm-bridge@1.2.98`启用`WEBGPU_WASM`后端，在 GPU 上完成预处理、排序和绘制。
    - WebGPU 支持自定义`SplatModifier`，需在 shader 工厂中提供`language === 'wgsl'`对应的实现。
    - 新增逐高斯状态位`SplatState.DisableSH`，禁用视角相关的 SH 颜色贡献，保留基础色。
2. **<font color="red">Breaking Changes</font>**
    - 移除`Splatting.pack.sortedLayoutEnabled`，调用方需删除相关配置。
    - 移除`Splatting.sort.frustumCullingEnabled`和`Splatting.sort.frustumCullingClipScale`，调用方需删除相关配置。
    - 将`Splatting.toneMapping`并入`Splatting.composite`：
        - `toneMapping.toneMapping`迁移为`composite.toneMapping`。
        - `toneMapping.exposure`迁移为`composite.exposure`。
        - 删除独立的`toneMapping.enabled`，改由`composite.enabled`统一控制离屏合成及色调映射；`composite.highPrecisionEnabled`仍控制中间颜色缓冲精度。
3. WebGPU 后端说明
    - WebGPU 在渲染帧内执行 GPU 排序；WebGL 的排序间隔、相机/对象变化阈值及`pack.cameraRelativeUpdateDistanceThreshold`不作用于此路径。
    - `SplatSortedEvent`随 WebGPU 绘制流程触发，不再对应异步 CPU 排序任务的完成。

## 1.2.97

1. 优化
    - 优化`SplatLod`调度时性能

## 1.2.96

1. 新功能
    - `SplatModifier`支持`SourceTexture`

2. 修复
    - 修复`SplattingPlugin.flushSortTask`未处理异常

## 1.2.95

1. 修复
    - 修复`SplatModifier`兼容性异常

## 1.2.94

1. 优化
    - `SplatModifierShaderBlockFactory`中`isWebgpu`参数改为`language`

## 1.2.93

1. 新功能
    - `Splatting`支持环渲染模式
    - 新增`highlightKernel.selectedColor`支持高亮
    - 新增`SplatModifier`用于支持部分自定义渲染能力，允许业务自行实现动画
2. 修复
    - 修复`SplatReorderMaterial`移动端兼容性异常
3. 优化
    - 改造为标准的`ESM`
4. **<font color="red">Breaking Changes</font>**
    - 删除内置高斯动画相关实现与接口
    - 移除 subgroup transform 相关能力

## 1.2.92

1. 新功能
    - 新增`__INTERNAL__.disposeManagedContentAPI`方法，销毁并禁止使用`ContentManagedAPI`

## 1.2.91

1. 新功能
    - 新增`Splatting.pack.forceUnstableEnabled`配置，用于强制触发完整渲染流程
    - 新增`Splatting.sort.frustumCullingEnabled`配置，用于预剔除以提高性能
        - 会放大视角转动时画面黑边问题，实际场景使用需要慎重
    - 新增`Limits`用于描述`IRenderer`的限制
        - 部分`Capabilities`的字段标记为`deprecated`
2. 修复
    - 修复开启`cameraRelativeEnabled`以后`SplatHighlightKernel`高亮发生偏移
    - 在启用`MRT`时`clear`生效不正确的问题
    - 修复低精度 pack 时数据异常
3. 优化
    - 优化贴图尺寸计算，提升单个`Splat`对象场景时渲染性能

## 1.2.90

1. 修复
    - 修复`packCameraRelativeCenterIsDirty`状态异常

## 1.2.89

1. 新功能
    - `TextureFormat`添加枚举
        - 在`WebGL`环境内不一定可用
    - `PanoEnvMapMaterial`和`PanoSelectionMaterial`支持`SourceTexture`
    - splat 渲染管线新增高精度 pack/sort 支持，改善大坐标场景下的渲染精度
    - splat 渲染管线新增 camera-relative packing，减少 packed center 精度损失
2. 修复
    - `SourceTexture`移除`internal`标记
    - 现在会及时提交贴图更新命令
    - 修复`MeshPhongMaterial.setValues`, `MeshBasicMaterial.setValues`类型不正确的问题
    - 移除`ShaderBlendParameter`泛型
    - `export type`被错误重写的问题
    - 修复部分`import`的问题
    - 修复`Sprite`类型
3. 优化
    - 改进`api`文档
    - 改进编码风格开启`verbatimModuleSyntax` & `isolatedModules`，迁移至`OXC`
    - 使`MeshPhongMaterial`和`SpriteMaterial`的类型可以被推导
    - 移除`require`
    - 重构 `Splatting` 配置结构，拆分为 `pack`、`raster`、`sort`、`composite` 等分组
    - 调整 splat 相关默认参数

## 1.2.88

1. 新功能
    - 升级 `typescript: ^6.0.3` & `tslib: ^2.8.1`
2. 修复
    - `ContentBridge`缺失`normalized`
3. 优化
    - `__INNER__`替换为`__INTERNAL__` (仅类型)

## 1.2.87

1. 修复
    - `SnapshotRenderV2`中监听`SplatSortedEvent`没有及时移除的问题

## 1.2.86

1. 修复
    - `SnapshotRenderV2`渲染异步的问题

## 1.2.85

1. 修复
    - `Splatting`排序可能出现报错的问题
    - `dts-rollup`缺失

## 1.2.84

1. 优化
    - 改进贴图类型兼容，支持新贴图结构
        - 部分内部类型移除旧贴图兼容
2. 修复
    - `SourceTexture`重建后`sampler`没有同步的问题

## 1.2.83

1. 新功能
    - `Background`,`Ground`支持修改`up`以兼容不同坐标系(默认+Z)
        - 增加`Background.up`配置
    - `EnvMapBackground`增加`reverseVertical`选项
    - 新增`3D Gaussian Splatting`支持
2. 优化
    - `readPixelsAsync/readPixels`移除`checkFramebufferStatus`
    - 移除部分导出，仅内部使用，意外导出类型，裁剪部分接口
    - 优化`Background`相关实现，移除`Camera`结构
    - `IRenderer`新增`queueFlushTexture`接口用于手动添加一个将材质更新到GPU的任务
    - 新增`TextureFormat`，对齐`GPUTextureFormat`，用于新的内部材质
    - 新增`SourceTexture`通用含数据贴图容器，支持修改重传，构造后不允许修改显存相关参数
    - 简化`RenderAttachment`，构造后不允许修改显存相关参数
    - 移除`arraybuffer-loader`
    - 内联小型图片资源
    - 标准化部分枚举名称

## 1.2.82

1. 修复
    - 修复`MeshBVH`构造异常

## 1.2.81

1. 修复
    - 修复`indexEdgeThickness`,`normalEdgeThickness`,`depthEdgeThickness`可能不生效的问题
2. 优化
    - 新增`SpriteBufferGeometry`用于内部处理

## 1.2.80

1. 新功能
    - 兼容WebXR
2. 修复
    - 修复在某些情况下`Sprite`未能在`transparentLine`模式下正确渲染的问题
3. 优化
    - 允许自定义内部使用的`raf`，用以兼容WebXR

## 1.2.79

1. 新功能
    - `stylizeFilter`支持`target`用以控制应用范围
        - `applyToBackgroundAndGround`已废弃
2. 优化
    - 移除`StylizePlugin`的`applyToBackgroundAndGround`配置
        - 使用`target`替代

## 1.2.78

1. 新功能
    - 添加`ToneMapping`相关资源
    - `FilterMaterial`添加`hue`支持
        - 优化`FilterMaterial`应用目标

## 1.2.75(alias: 1.2.76, 1.2.77)

1. 优化
    - 改进`ContentBridge.bufferAttributeSetData`入参

## 1.2.74

1. 新功能
    - `MeshBasicMaterial`支持通过`enableVertexColor`开启顶点颜色渲染
    - `Texture2D`添加`HTMLVideoElement`、`VideoFrame`、`OffscreenCanvas`支持
        - `VideoFrame`由于`ts3.8`类型缺失暂不对外
2. 优化
    - 移除`ShaderVaryingTypes`中`vertexColor4&vTextureId&v_maskUV`

## 1.2.73

1. 优化
    - 部分基础lib迁移至`@qunhe/egs-lib`

## 1.2.72

1. 新功能
    - 添加`BC7`,`ETC2`压缩纹理支持
    - 规范化`BCN`,`ASTC`系列压缩纹理格式命名
        - 旧格式标记为弃用，添加等价替换
        - `DXT1` -> `BC1`, `DXT3` -> `BC2`, `DXT5` -> `BC3`
        - `ASTC`系列添加`UNORM`结尾描述
    - 添加 WebGPU 管线 `BC7` 压缩支持
        - 目前默认使用 `BC7`（原为 `BC3HighQuality`）
    - 添加`SRGB`压缩纹理格式
2. 优化
    - 移除`WGLConstantsConvertor.convertCompressedPixelFormat`

## 1.2.71

1. 修复
    - 修复点 pick 计算屏幕空间 tolerance 不正确的问题
    - `RenderColorAttachmentNode.formatKey`未包含`mipmap`的问题
    - `clear`可能没有正确clear的问题
2. 新功能
    - `Intersection`添加标准化`primitiveIndex`
3. 优化
    - 移除`Renderer.resolveTargetContent`, 采用pass进行控制
    - 精简`IRenderer`接口
        - `beginPass`, `endPass`, `flushCommands`现在为必选接口
        - 移除`getClearColor`,`getClearAlpha`,`setClearAlpha`,`clearColor`,`clearDepth`,`clearStencil`,`setClearStencil`,`getViewport`
4. **<font color="red">Breaking Changes</font>**
    - 移除`Raycaster.getPrecisionToleranceSq`(未使用)

## 1.2.70

1. 优化
    - 重命名`TargetAttachment` -> `RenderAttachment`

## 1.2.69

1. 修复
    - `Outline`管线开启时在发生窗口 resize 造成大量错误 log 的问题

## 1.2.68

1. 修复
    - 修复`Material.colorWriteMasks`不能正确生效的问题
    - 修复`Viewport.snapshotRenderResult`默认大小不正确的问题
    - 修复`resolution`可能不正确的问题
2. 优化
    - `PassNode`支持完全自定义
    - `Texture`加入`dimension`和`viewDimension`
    - `RenderTarget`加入第三维度
    - `RenderAttachmentNode`与`RenderTargetNode`管理采用`TextureViewDimension`
    - 改进`TargetTexture`结构
        - 重命名`TargetTexture` -> `TargetAttachment`
        - `TargetAttachment`现在兼容所有类型(2D,3D,Cube,2DArray,Depth,Color)
3. **<font color="red">Breaking Changes</font>**
    - 移除`Viewer.enableGpuDrivenCompressedTexture`, `Viewer.enableGpuDrivenHighQualityCompression`(未使用)
    - 移除`RenderProxyManager.enableGpuDrivenCompressedTexture`, `RenderProxyManager.enableGpuDrivenHighQualityCompression`(未使用)
    - 移除`ViewerConfig.gpuDriven.compressedTextureEnabled`, `ViewerConfig.gpuDriven.highQualityCompressionEnabled`(未使用)

## 1.2.66(alias: 1.2.67)

1. 修复
    - `HighlightPlugin`在`RenderTarget`销毁后任然持有资源的问题

## 1.2.65

1. 新功能
    - `OIT`支持 MSAA(仅 WebGPU)
    - `viewport`支持独立修改`DrivenCullingConfig`
2. 修复
    - 正交相机默认关闭遮挡剔除
    - 修复`PopMerge`结果在移动端渲染异常
3. 优化
    - 上报持续性`validation`失败
    - 新增`ApplicationTimer`用于记录应用关键时间节点
    - 移除`enableMultiSample`中默认关闭`stencil`
        - `enableMultiSample`节点手动添加`disableStencil`
    - 优化`RenderTarget`重新实现`RenderTarget`和`TargetTexture`相关实现，重新实现`RenderTargetNode`
    - `viewer.readRenderResult`增加弃用相关错误信息
4. 其他
    - 同步`1.1.252`

## 1.2.64

1. 其他
    - 新增部分 WASM 移除功能
    - 同步`1.1.251`

## 1.2.62(alias: 1.2.63)

1. 改进
    - 增加`occlusionCullingBias`参数用于减少自遮挡问题

## 1.2.60(alias: 1.2.61)

1. 其他
    - 同步`1.1.250`

## 1.2.58(alias: 1.2.59)

1. 修复
    - 新建`Viewer`时`gpuDriven`没有按照标记启用的问题
2. 改进
    - `Bridge`动态初始化采用`Viewer.instances`

## 1.2.56(alias: 1.2.57)

1. 修复
    - 修复`Capabilities`部分参数可能不正确的问题
2. 其他
    - 新增`afterFrameRender`内部接口
    - `IRenderer.beforeFrameRender` & `IRenderer.afterFrameRender`增加`FrameId`参数
    - 新增`WebGPUUnstable`事件

## 1.2.55

1. 修复
    - 修复`Capabilities`初始化状态

## 1.2.54

1. 优化
    - 移除对 WebGLExtensions 的强依赖
    - 添加`data-engine`
2. 其他
    - 同步 1.1.247

## 1.2.51(alias: 1.2.52, 1.2.53)

1. 优化
    - 优化内部`frameId`记录时机

## 1.2.50

1. 优化
    - 优化内部`frameId`记录时机

## 1.2.49

1. 优化
    - 优化内部`frameId`，现在`frameId`仅与`requestAnimationFrame`相关
2. 修复
    - 在启用`WebGPU`时替换`HTMLCanvasElement.toDataURL`与`HTMLCanvasElement.toBlob`实现，以确保其能正常工作
3. 其他
    - 同步`1.1.246`

## 1.2.48

1. 修复
    - `WeakCollections`移除合并产生的异常对象
    - `Quad`可能没有正确更新 uv 的问题
2. 优化
    - 移除不必要的环境检测 log
    - 添加废弃标记

## 1.2.40

1. 新功能
    - HZB 支持多视图
2. 优化
    - 默认开启`gpuDriven`
    - 优化`hzb`生成渲染
3. 修复
    - 修复`MixOITMaterial`中`texelFetch`坐标不正确的问题
4. **<font color="red">Breaking Changes</font>**
    - 弃用`ArrayCamera`支持
5. 其他
    - 同步`1.1.245`

## 1.2.39

1. 优化
    - `Renderer`初始化完成后`requestRender`

## 1.2.38

1. 优化
    - 优化动态载入初始状态同步

## 1.2.37

1. 修复
    - 修复`PassNode.configRenderPass`没有去完全执行的问题

## 1.2.36

1. 修复
    - 修复多`viewport`系统下 config 获取报错的问题

## 1.2.33

1. 修复
    - 修复不明原因造成内存异常增长

## 1.1.243

1. 优化
    - `ViewerPlugin.beforeRendering` & `ViewerPlugin.afterRendering`标记为可选参数以保证兼容性

## 1.2.28

1. 其他
    - 同步`1.1.243`

## 1.2.27

1. 优化
    - 减少因为页面大小变化导致部分资源失效后产生异常的 log
2. 新功能
    - 同步`1.1.242`, 主要包括动画相关实现

## 1.2.25(alias: 1.2.26)

1. 其他
    - 同步`1.1.241`

## 1.2.22(alias: 1.2.23, 1.2.24)

1. 其他
    - 同步`1.1.240`

## 1.2.16(alias: 1.2.17, 1.2.18, 1.2.19, 1.1.20, 1.2.21)

1. 其他
    - 同步`1.1.239`

## 1.2.15

1. 修复
    - Rename `OIT` -> `oit`保持兼容

## 1.2.13(alias: 1.2.14)

1. 修复
    - 修复`skyPre`可能无渲染结果的问题

## 1.2.12

1. 新功能
    - `shadowmap`支持`GpuDriven`渲染生成
2. 其他
    - 同步`1.1.237`

## 1.2.11

1. 修复
    - 修正`planar shadow`在 culling 阶段的实现
    - 修复修改`highlight`设置可能不生效的问题

## 1.2.10

1. 其他
    - 同步`1.1.236`

## 1.2.9

1. 其他
    - 同步`1.1.235`

## 1.2.8

1. 其他
    - 同步`1.1.234`

## 1.2.7

1. 其他
    - 同步`1.1.232`

## 1.2.4

1. 新功能
    - 新增`WebGL1`渲染后端计数
    - 移除 mac workaround

## 1.2.3

1. 新功能
    - 同步 1.1.231
    - 空闲时尝试回收长时间未使用的 GPU 资源(仅 WASM)

## 1.2.2

1. 新功能
    - 导出`env`相关变量
2. 修复
    - 修复类型导出裁剪遗漏

## 1.2.0

1. 新功能
    - 新增 WebGPU 支持，新增 WebGPU 高级管线
2. **<font color="red">Breaking Changes</font>**
    - 同步截图接口已废弃，在 WebGPU 渲染器下不再工作
