#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const file = path.join(ROOT, 'public/sitemap.xml')
if (!fs.existsSync(file)) process.exit(0)

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
let xml = fs.readFileSync(file, 'utf8')

if (/<lastmod>[^<]*<\/lastmod>/.test(xml)) {
  xml = xml.replace(/<lastmod>[^<]*<\/lastmod>/g, `<lastmod>${today}</lastmod>`)
} else {
  xml = xml.replace(/(<loc>[^<]*<\/loc>)/g, `$1\n    <lastmod>${today}</lastmod>`)
}

fs.writeFileSync(file, xml)
console.log(`[sitemap] lastmod -> ${today}`)
