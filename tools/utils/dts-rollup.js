import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPackageJSON } from 'node:module';
import chalk from 'chalk';
import { sync } from 'glob';
import { Extractor, ExtractorConfig } from '@microsoft/api-extractor';
import { deepMerge, toPosixPath } from './dts-rollup/text-edits.js';
import { collectBundledPackageInfos, stageBundledPackages } from './dts-rollup/bundled-packages.js';
import { prepareExternalStubsAndNormalize } from './dts-rollup/external-stubs.js';
import { detectTypeOnlyExports } from './dts-rollup/type-only-exports.js';
import { postProcessRollupDts } from './dts-rollup/post-process.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_API_EXTRACTOR_CONFIG_PATH = path.resolve(__dirname, './api-extractor.json');

function resolveProjectTokenPath(projectDir, configPath, fallbackRelativePath) {
    const rawPath = configPath ?? fallbackRelativePath;
    return path.resolve(projectDir, rawPath.replace(/<projectFolder>/g, '.'));
}

function collectProjectDtsFiles(projectDir) {
    return sync('./build/**/*.d.ts', { cwd: projectDir, nodir: true })
        .filter(item => !toPosixPath(item).includes('/.api-extractor/'))
        .map(item => path.resolve(projectDir, item));
}

function writeApiExtractorTsconfig({ apiExtractorDir, entryFilePath, modulePaths }) {
    const tsconfig = {
        compilerOptions: {
            newLine: 'lf',
            baseUrl: '.',
            paths: modulePaths,
            target: 'ESNext',
            module: 'ESNext',
            moduleResolution: 'bundler',
            strict: false,
            skipLibCheck: true,
            lib: ['ESNext', 'DOM'],
            types: [],
            ignoreDeprecations: '6.0',
        },
        files: [toPosixPath(path.relative(apiExtractorDir, entryFilePath))],
    };

    const tsconfigPath = path.resolve(apiExtractorDir, 'tsconfig.json');
    fs.writeFileSync(tsconfigPath, `${JSON.stringify(tsconfig, null, 2)}\n`);
    return tsconfigPath;
}

function mergeManualTypeOnlyExports(detectedNames, manualTypeOnlyExports) {
    if (!Array.isArray(manualTypeOnlyExports) || manualTypeOnlyExports.length === 0) {
        return detectedNames;
    }

    const merged = new Set(detectedNames);
    for (const entry of manualTypeOnlyExports) {
        if (typeof entry === 'string' && entry.length > 0) {
            merged.add(entry);
        } else if (entry && typeof entry.name === 'string' && entry.name.length > 0) {
            merged.add(entry.name);
        }
    }
    return merged;
}

function restoreFiles(originals) {
    for (const [filePath, content] of originals) {
        fs.writeFileSync(filePath, content);
    }
}

function cleanupBuildDeclarations(projectDir) {
    const removePatterns = ['./build/**/*.d.ts', './build/**/*.d.ts.map', './build/tsconfig.tsbuildinfo'];
    for (const pattern of removePatterns) {
        const files = sync(pattern, { cwd: projectDir, nodir: true });
        for (const file of files) {
            fs.rmSync(path.resolve(projectDir, file), { force: true });
        }
    }
}

export function rollup(projectDir, options = {}) {
    const baseConfig = ExtractorConfig.loadFile(DEFAULT_API_EXTRACTOR_CONFIG_PATH);
    const configObject = options?.extractorConfig ? deepMerge(baseConfig, options.extractorConfig) : baseConfig;
    configObject.projectFolder = projectDir;

    const entryFilePath = resolveProjectTokenPath(
        projectDir,
        configObject.mainEntryPointFilePath,
        './build/index.d.ts',
    );
    const bundledPackageInfos = collectBundledPackageInfos(projectDir, configObject.bundledPackages ?? []);
    configObject.bundledPackages = bundledPackageInfos.map(info => info.name);

    const apiExtractorDir = path.resolve(projectDir, 'build/.api-extractor');
    const stubsDir = path.resolve(apiExtractorDir, 'node_modules');
    fs.rmSync(apiExtractorDir, { recursive: true, force: true });
    fs.mkdirSync(apiExtractorDir, { recursive: true });

    let normalizedOriginals = new Map();

    try {
        const stagedBundled = stageBundledPackages(bundledPackageInfos, apiExtractorDir);
        const projectDtsFiles = collectProjectDtsFiles(projectDir);
        const bundledDtsFiles = [...stagedBundled.values()].flatMap(info => info.dtsFiles);

        const stubResult = prepareExternalStubsAndNormalize({
            projectDtsFiles,
            bundledDtsFiles,
            bundledPackageNames: configObject.bundledPackages,
            apiExtractorDir,
            stubsDir,
        });
        normalizedOriginals = stubResult.normalizedOriginals;

        const modulePaths = { ...stubResult.stubPaths };
        for (const [packageName, staged] of stagedBundled) {
            modulePaths[packageName] = [toPosixPath(path.relative(apiExtractorDir, staged.entryPath))];
        }

        const tsconfigFilePath = writeApiExtractorTsconfig({
            apiExtractorDir,
            entryFilePath,
            modulePaths,
        });

        const detectedTypeOnlyExports = detectTypeOnlyExports(tsconfigFilePath, entryFilePath, stubsDir);
        const typeOnlyExportNames = mergeManualTypeOnlyExports(detectedTypeOnlyExports, options?.typeOnlyExports);

        configObject.compiler.tsconfigFilePath = tsconfigFilePath;
        const packageJsonFullPath = path.resolve(projectDir, 'package.json');
        const extractorConfig = ExtractorConfig.prepare({
            configObject,
            configObjectFullPath: DEFAULT_API_EXTRACTOR_CONFIG_PATH,
            packageJsonFullPath,
        });

        const extractorResult = Extractor.invoke(extractorConfig, {
            showVerboseMessages: false,
            typescriptCompilerFolder: fs.realpathSync(path.dirname(findPackageJSON('typescript', import.meta.url))),
        });
        if (!extractorResult.succeeded) {
            throw new Error(
                `API Extractor failed with ${extractorResult.errorCount} errors ` +
                    `and ${extractorResult.warningCount} warnings.`,
            );
        }

        const rawRollupContent = fs.readFileSync(extractorConfig.publicTrimmedFilePath, 'utf8');
        const finalRollupContent = postProcessRollupDts(rawRollupContent, typeOnlyExportNames);

        fs.rmSync(apiExtractorDir, { recursive: true, force: true });
        cleanupBuildDeclarations(projectDir);
        fs.mkdirSync(path.dirname(entryFilePath), { recursive: true });
        fs.writeFileSync(entryFilePath, finalRollupContent);
        normalizedOriginals.clear();

        console.log(chalk.bold.green('[build]: api extractor finished.'));
    } catch (error) {
        restoreFiles(normalizedOriginals);
        throw error;
    } finally {
        fs.rmSync(apiExtractorDir, { recursive: true, force: true });
    }
}
