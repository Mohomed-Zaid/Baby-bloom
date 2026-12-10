import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const SUPABASE_DIR = path.join(ROOT, 'supabase')
const PERMISSIONS_TS = path.join(ROOT, 'src', 'config', 'permissions.ts')
const ADMIN_SERVICE_TS = path.join(ROOT, 'src', 'services', 'adminService.ts')

function collectSqlInsertedPermissions() {
  const inserted = new Set()
  const files = fs
    .readdirSync(SUPABASE_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => {
      const na = parseInt(a.split('_')[0], 10) || 0
      const nb = parseInt(b.split('_')[0], 10) || 0
      return na - nb
    })

  for (const file of files) {
    const content = fs.readFileSync(path.join(SUPABASE_DIR, file), 'utf8')

    // Handle 3_permissions.sql cross-join generator
    if (content.includes('from modules cross join actions')) {
      const modMatch = content.match(/with\s+modules\s*\(\s*module\s*\)\s+as\s*\(\s*values([\s\S]*?)\)\s*,\s*actions/i)
      const actMatch = content.match(/actions\s*\(\s*action_name\s*\)\s+as\s*\(\s*values([\s\S]*?)\)\s*insert/i)
      if (modMatch && actMatch) {
        const mods = [...modMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
        const acts = [...actMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
        for (const m of mods) {
          for (const a of acts) {
            inserted.add(`${m}.${a}`)
          }
        }
      }
    }

    // Handle explicit insert into public.permissions (...) values (...)
    const insertRegex = /insert\s+into\s+public\.permissions\s*\(\s*permission_key[^)]*\)\s*values([\s\S]*?)(?:on\s+conflict|;)/gi
    let match
    while ((match = insertRegex.exec(content)) !== null) {
      const valuesBlock = match[1]
      // Each tuple starts with '(' followed by 'permission_key'
      const tupleRegex = /\(\s*'([a-z0-9_]+\.[a-z0-9_]+)'\s*,/gi
      let tm
      while ((tm = tupleRegex.exec(valuesBlock)) !== null) {
        inserted.add(tm[1])
      }
    }
  }

  return { inserted, files }
}

function collectConfigPermissions() {
  const content = fs.readFileSync(PERMISSIONS_TS, 'utf8')
  const keys = new Map()
  // Match lines inside `export const permissions = { ... } as const`
  const blockMatch = content.match(/export\s+const\s+permissions\s*=\s*\{([\s\S]*?)\}\s*as\s+const/)
  const block = blockMatch ? blockMatch[1] : content
  const regex = /'([a-z0-9_]+\.[a-z0-9_]+)'/gi
  let m
  while ((m = regex.exec(block)) !== null) {
    const key = m[1]
    if (!keys.has(key)) keys.set(key, [])
    keys.get(key).push('src/config/permissions.ts')
  }
  return keys
}

function collectSqlCheckedPermissions(files) {
  const checked = new Map()
  for (const file of files) {
    const content = fs.readFileSync(path.join(SUPABASE_DIR, file), 'utf8')
    const regex = /user_has_permission\s*\(\s*'([^']+)'\s*\)/gi
    let m
    while ((m = regex.exec(content)) !== null) {
      const key = m[1]
      if (!checked.has(key)) checked.set(key, new Set())
      checked.get(key).add(`supabase/${file}`)
    }
  }
  return checked
}

function collectAdminMockPermissions() {
  const content = fs.readFileSync(ADMIN_SERVICE_TS, 'utf8')
  const keys = new Map()
  const blockMatch = content.match(/STANDARD_PERMISSIONS_CATALOGUE[^=]*=\s*\[([\s\S]*?)\]\s*(?:\n|$)/)
  const block = blockMatch ? blockMatch[1] : content
  const regex = /permission_key\s*:\s*'([a-z0-9_]+\.[a-z0-9_]+)'/gi
  let m
  while ((m = regex.exec(block)) !== null) {
    const key = m[1]
    if (!keys.has(key)) keys.set(key, [])
    keys.get(key).push('src/services/adminService.ts')
  }
  return keys
}

const { inserted, files } = collectSqlInsertedPermissions()
const configKeys = collectConfigPermissions()
const sqlCheckedKeys = collectSqlCheckedPermissions(files)
const adminMockKeys = collectAdminMockPermissions()

const failures = []

for (const [key, sources] of configKeys.entries()) {
  if (!inserted.has(key)) {
    failures.push({ key, source: sources[0], reason: 'Used in src/config/permissions.ts but never inserted into public.permissions' })
  }
}

for (const [key, sources] of sqlCheckedKeys.entries()) {
  if (!inserted.has(key)) {
    failures.push({ key, source: [...sources].join(', '), reason: 'Passed to user_has_permission() in SQL but never inserted into public.permissions' })
  }
}

for (const [key, sources] of adminMockKeys.entries()) {
  if (!inserted.has(key)) {
    failures.push({ key, source: sources[0], reason: 'Listed in STANDARD_PERMISSIONS_CATALOGUE mock list but never inserted into public.permissions' })
  }
}

if (failures.length > 0) {
  console.error(`verify:permissions FAILED (${failures.length} missing permission key(s)):\n`)
  for (const f of failures) {
    console.error(`  - ${f.key}  [${f.source}]  (${f.reason})`)
  }
  process.exit(1)
}

console.log(
  `verify:permissions PASSED: ${inserted.size} SQL permission(s); checked ${configKeys.size} config keys, ${sqlCheckedKeys.size} SQL user_has_permission() keys, ${adminMockKeys.size} admin mock keys.`
)
