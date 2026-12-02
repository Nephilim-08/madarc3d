import { get } from '@vercel/blob';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

function verifyToken(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payload, suppliedSignature] = parts;
  const expectedSignature = createHmac('sha256', secret)
    .update(payload)
    .digest();

  let actualSignature;
  try {
    actualSignature = Buffer.from(suppliedSignature, 'base64url');
  } catch {
    return null;
  }

  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) return null;

  let data;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!data || typeof data.pathname !== 'string' || typeof data.name !== 'string') return null;
  if (!Number.isInteger(data.exp) || data.exp < Math.floor(Date.now() / 1000)) return null;

  const pathname = data.pathname.replace(/^\/+/, '');
  if (
    !pathname.startsWith('demandes/') ||
    pathname.split('/').some((part) => !part || part === '.' || part === '..') ||
    !/\.(stl|obj|3mf)$/i.test(pathname)
  ) return null;

  return { pathname, name: data.name.slice(0, 200) };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Méthode non autorisée.');
  }

  const token = typeof req.query?.token === 'string'
    ? req.query.token
    : new URL(req.url, 'https://madarc3d.vercel.app').searchParams.get('token');

  const file = verifyToken(token, process.env.BLOB_READ_WRITE_TOKEN);
  if (!file) return res.status(403).send('Lien invalide ou expiré.');

  try {
    const result = await get(file.pathname, { access: 'private' });
    if (!result || result.statusCode !== 200 || !result.stream) {
      return res.status(404).send('Fichier introuvable.');
    }

    const safeName = file.name.replace(/[\r\n"\\/]/g, '_');
    const fallbackName = safeName.replace(/[^\x20-\x7E]/g, '_') || 'modele-3d';
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');

    await pipeline(Readable.fromWeb(result.stream), res);
  } catch (error) {
    console.error('Téléchargement Blob échoué:', error);
    if (!res.headersSent) return res.status(500).send('Impossible de télécharger le fichier.');
    res.destroy(error);
  }
}
