import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const RAW_PRINT_SCRIPT = resolve(process.cwd(), 'scripts', 'print-raw-windows.ps1')
const DEFAULT_PRINTER_NAME = 'Xprinter XP-246B'
const MAX_PAYLOAD_BYTES = 64 * 1024

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = []
    let total = 0
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > MAX_PAYLOAD_BYTES) {
        rejectBody(new Error('Payload too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolveBody(text ? JSON.parse(text) : {})
      } catch (err) {
        rejectBody(err)
      }
    })
    req.on('error', rejectBody)
  })
}

function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

function runPowerShell(args) {
  return new Promise((resolveOut, rejectOut) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args],
      { timeout: 15000, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          rejectOut(new Error(String(stderr || err.message || 'PowerShell error').trim()))
          return
        }
        resolveOut(String(stdout || '').trim())
      }
    )
  })
}

export function xprinterWindowsBridgePlugin() {
  return {
    name: 'xprinter-windows-bridge',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/xprinter/status', async (req, res, next) => {
        if (req.method !== 'GET') return next()
        if (process.platform !== 'win32') {
          sendJson(res, 200, { available: false, reason: 'Windows only' })
          return
        }
        try {
          const out = await runPowerShell([
            '-Command',
            `Get-Printer -Name '${DEFAULT_PRINTER_NAME}' -ErrorAction SilentlyContinue | Select-Object Name,PortName,DriverName,PrinterStatus | ConvertTo-Json -Compress`,
          ])
          if (!out) {
            sendJson(res, 200, {
              available: false,
              reason: `Printer "${DEFAULT_PRINTER_NAME}" not found in Windows.`,
            })
            return
          }
          const info = JSON.parse(out)
          sendJson(res, 200, {
            available: true,
            name: info.Name ?? DEFAULT_PRINTER_NAME,
            port: info.PortName ?? '',
            driver: info.DriverName ?? '',
            status: String(info.PrinterStatus ?? 'Normal'),
          })
        } catch (err) {
          sendJson(res, 200, {
            available: false,
            reason: err instanceof Error ? err.message : 'Could not query Windows printer',
          })
        }
      })

      server.middlewares.use('/api/xprinter/print', async (req, res, next) => {
        if (req.method !== 'POST') return next()
        if (process.platform !== 'win32') {
          sendJson(res, 501, {
            ok: false,
            error: 'Direct Windows spooler printing is only available on Windows.',
          })
          return
        }
        let tempDir = null
        try {
          const body = await readJsonBody(req)
          const tspl = typeof body.tspl === 'string' ? body.tspl : ''
          const printerName =
            typeof body.printerName === 'string' && body.printerName.trim()
              ? body.printerName.trim()
              : DEFAULT_PRINTER_NAME

          if (!tspl.trim()) {
            sendJson(res, 400, { ok: false, error: 'Missing TSPL print payload.' })
            return
          }

          tempDir = mkdtempSync(join(tmpdir(), 'babybloom-xp-'))
          const dataFile = join(tempDir, 'label.tspl')
          writeFileSync(dataFile, tspl, 'utf8')

          const out = await runPowerShell([
            '-File',
            RAW_PRINT_SCRIPT,
            '-PrinterName',
            printerName,
            '-DataFile',
            dataFile,
          ])

          sendJson(res, 200, { ok: true, printer: printerName, result: out })
        } catch (err) {
          sendJson(res, 500, {
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to send raw TSPL to Windows printer.',
          })
        } finally {
          if (tempDir) {
            try {
              rmSync(tempDir, { recursive: true, force: true })
            } catch {
              // ignore cleanup failure
            }
          }
        }
      })
    },
  }
}
