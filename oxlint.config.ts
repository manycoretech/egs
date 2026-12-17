import { defineConfig } from 'oxlint';

export default defineConfig({
    env: {
        browser: true,
        node: true,
        es2026: true,
    },
    plugins: ['eslint', 'typescript', 'unicorn', 'oxc', 'promise', 'import'],
    ignorePatterns: [
        'crates/**',
        '**/build/**',
        '**/dist/**',
        '**/wasm/**',
        '**/zstd-wasm/*.{js,d.ts}',
        '**/bin/**',
        '**/scripts/**',
        '**/*.impl.ts',
        '**/draco-loader/*.js',
        '**/sort-wasm/*.{js,d.ts}',
    ],
    rules: {
        curly: 'error',
        'no-console': 'off',
        'guard-for-in': 'off',
        'no-shadow': 'off',
        'no-use-before-define': 'off',
        'typescript/prefer-for-of': 'off',
        'no-loss-of-precision': 'off',
        'no-unused-expressions': [
            'deny',
            {
                allowShortCircuit: true,
                allowTernary: true,
            },
        ],
        'no-unused-vars': [
            'error',
            {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_',
            },
        ],
        'no-unused-private-class-members': 'off',
        'unicorn/no-new-array': 'off',
        'no-extra-boolean-cast': 'off',
        'typescript/no-this-alias': 'off',
        'typescript/no-duplicate-enum-values': 'off',
        'erasing-op': 'off',
        'import/extensions': ['error', 'ignorePackages'],
    },
});
