import { get } from '@vercel/blob'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

function verify(token, secret) {
  if (!token || !secret) return null
  const parts = String(token).split('.')
  if (parts.length !== 2) return null
  const [payload, signature] = parts
  const expected = createHmac('sha256', secret).update(payload).digest()
  let actual
  try { actual = Buffer.from(signature, 'base64url') } catch { return null }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
  let data
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) } catch { return null }
  if (!data || typeof data.pathname !== 'string' || typeof data.name !== 'string' || !Number.isInteger(data.exp) || data.exp < Math.floor(Date.now()/1000)) return null
  const pathname = data.pathname.replace(/^\/+/, '')
  if (!pathname.startsWith('slicer-results/') || !pathname.endsWith('.gcode') || pathname.split('/').some(p => !p || p === '.' || p === '..')) return null
  return { pathname, name: data.name.slice(0,160) }
}

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow','GET'); return res.status(405).send('Méthode non autorisée.') }
  const token = typeof req.query?.token === 'string' ? req.query.token : new URL(req.url,'https://madarc3d.vercel.app').searchParams.get('token')
  const file = verify(token, process.env.BLOB_READ_WRITE_TOKEN)
  if (!file) return res.status(403).send('Lien invalide ou expiré.')
  try {
    const result = await get(file.pathname, { access: 'private' })
    if (!result || result.statusCode !== 200 || !result.stream) return res.status(404).send('G-code introuvable.')
    const safe = file.name.replace(/[\r\n"\\/]/g,'_')
    const fallback = safe.replace(/[^\x20-\x7E]/g,'_') || 'madaRC3D.gcode'
    res.statusCode = 200
    res.setHeader('Content-Type','application/octet-stream')
    res.setHeader('Content-Disposition',`attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(safe)}`)
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cache-Control','private, no-store, max-age=0')
    await pipeline(Readable.fromWeb(result.stream), res)
  } catch (error) {
    console.error('Private G-code download failed:', error)
    if (!res.headersSent) return res.status(500).send('Téléchargement impossible.')
    res.destroy(error)
  }
}
