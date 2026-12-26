import { build } from 'esbuild'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const { metafile } = await build({
  entryPoints: ['src/client.tsx'], outfile: 'dist/client.js', format: 'cjs',
  bundle: true, platform: 'browser', target: 'es2022', loader: { '.css': 'text' },
  minify: true, metafile: true, define: { 'process.env.NODE_ENV': '"production"' },
  external: ['react', 'react-dom', '@deepseek-ai/*'],
  banner: { js: 'window.__ModuleLoader__.load({id:' + JSON.stringify(manifest.name) +
    ',factory:require=>{const module={exports:{}};const exports=module.exports;' },
  footer: { js: 'return module.exports}});' },
})
const host = await build({ entryPoints: ['src/host.ts'], outfile: 'dist/host.js', platform: 'node', format: 'esm',
  bundle: true, target: 'node22', minify: true, metafile: true, external: ['@deepseek-ai/*'] })

const vendors = new Map()
for (const [file, input] of Object.entries({ ...metafile.outputs['dist/client.js'].inputs, ...host.metafile.outputs['dist/host.js'].inputs })) {
  if (!file.startsWith('node_modules/') || !input.bytesInOutput) continue
  let root = dirname(file)
  while (root !== '.') {
    const names = await readdir(root)
    const license = names.find(n => /^licen[cs]e(\.md|\.txt)?$/i.test(n))
    if (license && names.includes('package.json')) {
      const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
      if (!vendors.has(pkg.name)) {
        vendors.set(pkg.name, [pkg.name + '@' + pkg.version, pkg.repository?.url ?? pkg.homepage, pkg.license,
          await readFile(join(root, license), 'utf8')].join('\n'))
      }
      break
    }
    root = dirname(root)
  }
  if (root === '.') throw Error('Missing license for ' + file)
}
await writeFile('dist/NOTICE.txt', [...vendors.values()].join('\n\n'))
console.log(manifest.displayName, manifest.version, Math.ceil(metafile.outputs['dist/client.js'].bytes / 1024) + ' KiB')
