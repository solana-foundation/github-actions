// See: https://rollupjs.org/introduction/

import commonjs from '@rollup/plugin-commonjs'
import nodeResolve from '@rollup/plugin-node-resolve'
import typescript from '@rollup/plugin-typescript'
import json from '@rollup/plugin-json'
import replace from '@rollup/plugin-replace'

// Splits shared code out of the entry files, so each file in dist/ has one
// job and a diff in dist/ shows which layer changed.
function manualChunks(id: string) {
  const path = id.replace(/\\/g, '/')
  if (path.includes('/node_modules/')) {
    // @actions/core and its HTTP stack; only the action loads these.
    if (/\/node_modules\/(@actions|@fastify|undici|tunnel)\//.test(path)) {
      return 'actions'
    }
    if (/\/node_modules\/(@solana|@solana-program|bs58|base-x)\//.test(path)) {
      return 'solana'
    }
    return 'vendor'
  }
  if (path.includes('/src/generated/')) return 'squads-client'
  // Entry-specific modules stay in their entry file.
  if (/\/src\/(index|main|cli|close-buffer-cli|e2e-harness)\.ts$/.test(path)) {
    return undefined
  }
  if (path.includes('/src/')) return 'lib'
  return undefined
}

const config = {
  // dist/index.js runs the action; dist/cli.js is the close-buffer command
  // line. Both are committed so the CLI runs from a clone without installing.
  // dist/e2e-harness.js drives the multisig in the end-to-end workflow, which
  // then needs no install of its own.
  input: {
    index: 'src/index.ts',
    cli: 'src/cli.ts',
    'e2e-harness': 'src/e2e-harness.ts'
  },
  output: {
    esModule: true,
    dir: 'dist',
    entryFileNames: '[name].js',
    chunkFileNames: 'chunks/[name].js',
    manualChunks,
    format: 'es',
    // The runner doesn't enable source maps, so they would only add weight to
    // the committed bundle.
    sourcemap: false
  },
  plugins: [
    replace({
      preventAssignment: true,
      values: {
        __filename: 'import.meta.url',
        __dirname: 'import.meta.url'
      }
    }),
    // tsconfig.json sets noEmit and covers tests and config files for the
    // editor, eslint and jest; the bundle compiles only src/. Nothing imports
    // this package, so type declarations in dist/ would go unused. tsconfig.json
    // sets allowJs, so without an explicit outDir the plugin picks a temporary
    // one outside dist/ and rejects it.
    typescript({
      include: ['src/**/*.ts'],
      noEmit: false,
      outDir: 'dist',
      declaration: false,
      sourceMap: false
    }),
    nodeResolve({
      preferBuiltins: true,
      exportConditions: ['node']
    }),
    commonjs({
      ignoreDynamicRequires: true
    }),
    json()
  ],
  external: []
}

export default config
