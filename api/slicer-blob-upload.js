import { handleUpload } from '@vercel/blob/client'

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

export default async function handler(req, res) {
  if (!cors(req, res)) return res.status(403).json({ error: 'Origine non autorisée.' })
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Méthode non autorisée.' })
  try {
    const body = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^slicer-results\/[a-zA-Z0-9._-]+\.gcode$/i.test(pathname)) throw new Error('Chemin G-code invalide.')
        return {
          access: 'private',
          maximumSizeInBytes: 50 * 1024 * 1024,
          allowedContentTypes: ['text/plain', 'application/octet-stream'],
          addRandomSuffix: true,
        }
      },
    })
    return res.status(200).json(body)
  } catch (error) {
    console.error('Slicer Blob upload error:', error)
    return res.status(400).json({ error: 'Impossible de préparer le stockage privé.' })
  }
}
