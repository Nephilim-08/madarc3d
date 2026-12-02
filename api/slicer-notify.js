import { head } from '@vercel/blob'
import { createHmac } from 'node:crypto'

const SITE_URL = 'https://madarc3d.vercel.app'
const LINK_LIFETIME_SECONDS = 7 * 24 * 60 * 60
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))

function cors(req, res) {
  const allowed = process.env.SLICER_ALLOWED_ORIGIN
  const origin = req.headers.origin
  if (allowed && origin === allowed) {
    res.setHeader('Access-Control-Allow-Origin', allowed)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  }
  return Boolean(allowed && origin === allowed)
}

function signedDownload(pathname, name) {
  const secret = process.env.BLOB_READ_WRITE_TOKEN
  if (!secret) throw new Error('BLOB_READ_WRITE_TOKEN manquant.')
  const payload = Buffer.from(JSON.stringify({
    pathname, name, exp: Math.floor(Date.now()/1000) + LINK_LIFETIME_SECONDS,
  })).toString('base64url')
  const sig = createHmac('sha256', secret).update(payload).digest('base64url')
  return SITE_URL + '/api/telecharger-gcode?token=' + payload + '.' + sig
}

export default async function handler(req, res) {
  if (!cors(req, res)) return res.status(403).json({ error: 'Origine non autorisée.' })
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée.' })

  try {
    const b = req.body || {}
    const url = new URL(String(b.url || ''))
    if (!url.hostname.endsWith('.private.blob.vercel-storage.com') || !url.pathname.startsWith('/slicer-results/')) {
      return res.status(400).json({ error: 'Fichier privé invalide.' })
    }
    const info = await head(url.toString())
    const pathname = String(info.pathname || '').replace(/^\/+/, '')
    if (!pathname.startsWith('slicer-results/') || !pathname.endsWith('.gcode') || info.size > 50*1024*1024) {
      return res.status(400).json({ error: 'Fichier G-code non conforme.' })
    }
    const name = String(b.fileName || pathname.split('/').pop()).slice(0, 160)
    const downloadUrl = signedDownload(pathname, name)
    const details = {
      model: String(b.modelName || 'Modèle non nommé').slice(0,160),
      printer: String(b.printer || 'Non précisée').slice(0,160),
      filament: String(b.filament || 'Non précisé').slice(0,100),
      grams: Number.isFinite(Number(b.grams)) ? Number(b.grams).toFixed(1) + ' g' : '—',
      duration: Number.isFinite(Number(b.durationSeconds)) ? Math.round(Number(b.durationSeconds)/60) + ' min' : '—',
    }
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || 'MadaRC3D <onboarding@resend.dev>',
        to: [process.env.MAIL_TO],
        subject: 'G-code prêt à vérifier — ' + details.model,
        html: '<h2>Nouveau slicing MadaRC3D</h2><p><b>Modèle :</b> '+esc(details.model)+'<br><b>Imprimante :</b> '+esc(details.printer)+'<br><b>Filament :</b> '+esc(details.filament)+'<br><b>Poids :</b> '+esc(details.grams)+'<br><b>Durée :</b> '+esc(details.duration)+'</p><p><a href="'+esc(downloadUrl)+'">Télécharger le G-code (lien privé valable 7 jours)</a></p><p>Le fichier a été généré dans le navigateur du client. Vérifiez le profil et le G-code avant toute impression.</p>',
      }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      console.error('Resend slicer notification failed:', data)
      return res.status(502).json({ error: 'Notification administrateur impossible.' })
    }
    return res.status(200).json({ ok: true })
  } catch (error) {
    console.error('Slicer notification error:', error)
    return res.status(400).json({ error: 'Résultat de slicing invalide.' })
  }
}
