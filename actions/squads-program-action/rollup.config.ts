// See: https://rollupjs.org/introduction/

import commonjs from '@rollup/plugin-commonjs'
import nodeResolve from '@rollup/plugin-node-resolve'
import typescript from '@rollup/plugin-typescript'
import json from '@rollup/plugin-json'
import replace from '@rollup/plugin-replace'

const config = {
  input: 'src/index.ts',
  output: {
    esModule: true,
    file: 'dist/index.js',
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
