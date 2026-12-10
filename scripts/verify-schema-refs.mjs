import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const SUPABASE_DIR = path.join(ROOT, 'supabase')
const SRC_DIR = path.join(ROOT, 'src')

function walkDir(dir, exts) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...walkDir(full, exts))
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full)
    }
  }
  return results
}

function stripSqlComments(sql) {
  return sql
    .replace(/--[^\r\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}

function splitTopLevelCommas(block) {
  const parts = []
  let depth = 0
  let inSingle = false
  let start = 0
  for (let i = 0; i < block.length; i++) {
    const ch = block[i]
    if (ch === "'" && block[i - 1] !== '\\') {
      inSingle = !inSingle
    } else if (!inSingle) {
      if (ch === '(') depth++
      else if (ch === ')') depth = Math.max(0, depth - 1)
      else if (ch === ',' && depth === 0) {
        parts.push(block.slice(start, i))
        start = i + 1
      }
    }
  }
  parts.push(block.slice(start))
  return parts
}

function parseSqlSchema() {
  const tables = new Map() // table -> Set<col>
  const views = new Set()
  const rpcs = new Set()

  const files = fs
    .readdirSync(SUPABASE_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => {
      const na = parseInt(a.split('_')[0], 10) || 0
      const nb = parseInt(b.split('_')[0], 10) || 0
      return na - nb
    })

  const CONSTRAINT_WORDS = new Set([
    'constraint',
    'primary',
    'unique',
    'foreign',
    'check',
    'exclude',
    'like',
  ])

  for (const file of files) {
    const raw = fs.readFileSync(path.join(SUPABASE_DIR, file), 'utf8')
    const sql = stripSqlComments(raw)

    // 1. CREATE TABLE [IF NOT EXISTS] [public.]name ( ... );
    const createTableRegex = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z_][a-z0-9_]*)\s*\(/gi
    let m
    while ((m = createTableRegex.exec(sql)) !== null) {
      const tableName = m[1].toLowerCase()
      const openIdx = m.index + m[0].length - 1
      let depth = 0
      let inSingle = false
      let endIdx = openIdx
      for (let i = openIdx; i < sql.length; i++) {
        const ch = sql[i]
        if (ch === "'" && sql[i - 1] !== '\\') inSingle = !inSingle
        else if (!inSingle) {
          if (ch === '(') depth++
          else if (ch === ')') {
            depth--
            if (depth === 0) {
              endIdx = i
              break
            }
          }
        }
      }
      const body = sql.slice(openIdx + 1, endIdx)
      if (!tables.has(tableName)) tables.set(tableName, new Set())
      const cols = tables.get(tableName)
      for (const item of splitTopLevelCommas(body)) {
        const trimmed = item.trim()
        if (!trimmed) continue
        const colMatch = trimmed.match(/^"?([a-z_][a-z0-9_]*)"?\s+/i)
        if (colMatch && !CONSTRAINT_WORDS.has(colMatch[1].toLowerCase())) {
          cols.add(colMatch[1].toLowerCase())
        }
      }
    }

    // 2. ALTER TABLE ... ADD [COLUMN] / RENAME COLUMN / DROP COLUMN
    const alterRegex = /alter\s+table\s+(?:only\s+)?(?:public\.)?([a-z_][a-z0-9_]*)\s+([^;]+);/gi
    while ((m = alterRegex.exec(sql)) !== null) {
      const tableName = m[1].toLowerCase()
      const clause = m[2]
      if (!tables.has(tableName)) tables.set(tableName, new Set())
      const cols = tables.get(tableName)

      const renameMatch = clause.match(/rename\s+(?:column\s+)?([a-z_][a-z0-9_]*)\s+to\s+([a-z_][a-z0-9_]*)/i)
      if (renameMatch) {
        cols.delete(renameMatch[1].toLowerCase())
        cols.add(renameMatch[2].toLowerCase())
      }

      const addRegex = /add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*)\s+(?!constraint\b|primary\b|unique\b|foreign\b|check\b)/gi
      let am
      while ((am = addRegex.exec(clause)) !== null) {
        const col = am[1].toLowerCase()
        if (!CONSTRAINT_WORDS.has(col)) cols.add(col)
      }

      const dropRegex = /drop\s+column\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)/gi
      let dm
      while ((dm = dropRegex.exec(clause)) !== null) {
        cols.delete(dm[1].toLowerCase())
      }
    }

    // 3. CREATE [OR REPLACE] [MATERIALIZED] VIEW [public.]name
    const viewRegex = /create\s+(?:or\s+replace\s+)?(?:materialized\s+)?view\s+(?:public\.)?([a-z_][a-z0-9_]*)\b/gi
    while ((m = viewRegex.exec(sql)) !== null) {
      views.add(m[1].toLowerCase())
    }

    // 4. CREATE [OR REPLACE] FUNCTION [public.]name
    const fnRegex = /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_][a-z0-9_]*)\s*\(/gi
    while ((m = fnRegex.exec(sql)) !== null) {
      rpcs.add(m[1].toLowerCase())
    }
  }

  return { tables, views, rpcs }
}

function stripTsComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\r\n]*/g, '$1')
}

function extractSelectColumns(selectStr) {
  const cols = []
  // Remove embedded relation blocks `alias:table(...)` or `table(...)`
  let cleaned = ''
  let depth = 0
  for (let i = 0; i < selectStr.length; i++) {
    const ch = selectStr[i]
    if (ch === '(') {
      depth++
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1)
    } else if (depth === 0) {
      cleaned += ch
    }
  }

  for (const part of cleaned.split(',')) {
    let token = part.trim()
    if (!token || token === '*') continue
    // If it was an embedded relation whose (...) was stripped (e.g. `product:products` or `branches` or `product:product_id`)
    if (/^[a-z0-9_]+![a-z0-9_]+$/i.test(token)) continue
    // Handle `alias:column`
    if (token.includes(':')) {
      const [aliasPart, targetPart] = token.split(':').map((s) => s.trim())
      // Embedded relation like `product:products` or `items:branch_transfer_shipment_items` or `source_branch:source_branch_id`
      // Note: `source_branch:source_branch_id` actually IS a column FK embed; `product:products` is a relation name.
      // Check if original selectStr had `targetPart(` right after it:
      if (new RegExp(`${targetPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(`).test(selectStr)) {
        continue
      }
      token = targetPart || aliasPart
    } else if (new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\(`).test(selectStr)) {
      // Plain embedded relation `branches(...)`
      continue
    }
    // Strip PostgREST type casts `col::text`
    token = token.split('::')[0].trim()
    if (/^[a-z_][a-z0-9_]*$/i.test(token)) {
      cols.push(token.toLowerCase())
    }
  }
  return cols
}

function verifySrcReferences({ tables, views, rpcs }) {
  const tsFiles = walkDir(SRC_DIR, ['.ts', '.tsx'])
  const errors = []

  for (const file of tsFiles) {
    const relPath = path.relative(ROOT, file).replace(/\\/g, '/')
    const raw = fs.readFileSync(file, 'utf8')
    const code = stripTsComments(raw)

    // Skip client.ts wrapper definitions
    if (relPath.endsWith('src/services/client.ts')) continue

    // 1. Verify RPC calls: .rpc('name'), callRpc('name'), rpc('name')
    const rpcRegex = /(?:callRpc|(?:\.|^|\b)rpc)\s*(?:<[^>]*>)?\s*\(\s*'([a-z_][a-z0-9_]*)'/gi
    let m
    while ((m = rpcRegex.exec(code)) !== null) {
      const rpcName = m[1].toLowerCase()
      if (!rpcs.has(rpcName)) {
        errors.push(`[RPC] ${relPath}: RPC '${rpcName}' is not defined in supabase/*.sql`)
      }
    }

    // 2. Verify table/view calls: .from('name'), getTable('name'), listLookup('name')
    const tableCallRegex = /(?:\.from|getTable|fromTable|listLookup)\s*(?:<[^>]*>)?\s*\(\s*'([a-z_][a-z0-9_]*)'/gi
    const matches = []
    while ((m = tableCallRegex.exec(code)) !== null) {
      matches.push({ name: m[1].toLowerCase(), index: m.index, end: m.index + m[0].length })
    }

    for (let i = 0; i < matches.length; i++) {
      const { name, end } = matches[i]
      const isTable = tables.has(name)
      const isView = views.has(name)
      if (!isTable && !isView) {
        errors.push(`[TABLE/VIEW] ${relPath}: '${name}' is not defined as a table or view in supabase/*.sql`)
        continue
      }

      // Only validate column names strictly against base tables (views project arbitrary joined columns)
      if (!isTable) continue

      const tableCols = tables.get(name)
      // Inspect chained methods up to the next table call, function boundary, or max 700 chars
      const nextStart = i + 1 < matches.length ? matches[i + 1].index : code.length
      const slice = code.slice(end, Math.min(nextStart, end + 700))

      // Stop slice at `async function` / `export function` / `export const`
      const boundary = slice.search(/\n(?:export\s+)?(?:async\s+)?(?:function|const)\s+[a-zA-Z_]/)
      const chain = boundary === -1 ? slice : slice.slice(0, boundary)

      // .select('...')
      const selectMatch = chain.match(/\.select\s*\(\s*(['"`])([\s\S]*?)\1/)
      if (selectMatch) {
        const cols = extractSelectColumns(selectMatch[2])
        for (const col of cols) {
          if (!tableCols.has(col)) {
            errors.push(`[COLUMN] ${relPath}: '${name}.${col}' in .select() does not exist on table '${name}'`)
          }
        }
      }

      // .eq('col', ...), .order('col', ...), .in('col', ...), .gte('col', ...), .lte('col', ...)
      const filterRegex = /\.(eq|order|in|gte|lte)\s*\(\s*'([a-z_][a-z0-9_]*)'/gi
      let fm
      while ((fm = filterRegex.exec(chain)) !== null) {
        const method = fm[1]
        const col = fm[2].toLowerCase()
        if (!tableCols.has(col)) {
          errors.push(`[COLUMN] ${relPath}: '${name}.${col}' in .${method}() does not exist on table '${name}'`)
        }
      }
    }
  }

  return errors
}

const schema = parseSqlSchema()
const errors = verifySrcReferences(schema)

if (errors.length > 0) {
  console.error(`verify:schema FAILED (${errors.length} issue(s)):\n`)
  for (const err of errors) {
    console.error(`  - ${err}`)
  }
  process.exit(1)
}

console.log(
  `verify:schema PASSED: ${schema.tables.size} tables, ${schema.views.size} views, ${schema.rpcs.size} RPCs verified against src/.`
)
