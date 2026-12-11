// See: https://rollupjs.org/introduction/

import commonjs from '@rollup/plugin-commonjs'
import nodeResolve from '@rollup/plugin-node-resolve'
import typescript from '@rollup/plugin-typescript'
import json from '@rollup/plugin-json'
import replace from '@rollup/plugin-replace'

const config = {
  // dist/index.js runs the action; dist/cli.js is the close-buffer command
  // line. Both are committed so the CLI runs from a clone without installing.
  input: { index: 'src/index.ts', cli: 'src/cli.ts' },
  output: {
    esModule: true,
    dir: 'dist',
    entryFileNames: '[name].js',
    chunkFileNames: '[name].js',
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
    // this package, so type declarations in dist/ would go unused.
    typescript({
      include: ['src/**/*.ts'],
      noEmit: false,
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
