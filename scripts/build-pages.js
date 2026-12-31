import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const endpoint = process.env.PAGES_API ? new URL(process.env.PAGES_API) : null
if (endpoint && (
  endpoint.protocol !== 'https:' || endpoint.pathname !== '/api' || endpoint.username ||
  endpoint.password || endpoint.search || endpoint.hash
)) {
  throw Error('PAGES_API must be an HTTPS URL ending in /api')
}

const output = process.argv[2] || 'dist'
await mkdir(output, { recursive: true })
await cp('public', output, { recursive: true })
for (const [folder, dependency] of [
  ['jua', '@fontsource/jua'],
  ['noto', '@fontsource-variable/noto-sans-kr'],
]) {
  const target = join(output, folder)
  await mkdir(target, { recursive: true })
  for (const file of ['index.css', 'files', 'LICENSE'])
    await cp(join('node_modules', dependency, file), join(target, file), { recursive: true })
}
const htmlFile = join(output, 'index.html')
const html = await readFile(htmlFile, 'utf8')
await writeFile(htmlFile, html.replace('<title>', `<meta name="game-api" content="${endpoint?.href ?? ''}" />\n    <title>`))
