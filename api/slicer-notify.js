import { head, put, del } from '@vercel/blob'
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
  const payload = Buffer.from(JSON.stringify({pathname,name,exp:Math.floor(Date.now()/1000)+LINK_LIFETIME_SECONDS})).toString('base64url')
  const sig = createHmac('sha256',secret).update(payload).digest('base64url')
  return SITE_URL+'/api/telecharger-gcode?token='+payload+'.'+sig
}
function clean(value,max=160){return String(value??'').trim().slice(0,max)}
export default async function handler(req,res) {
  if (!cors(req,res)) return res.status(403).json({error:'Origine non autorisée.'})
  if (req.method==='OPTIONS') return res.status(204).end()
  if (req.method!=='POST') return res.status(405).json({error:'Méthode non autorisée.'})
  let lockUrl
  try {
    const b=req.body||{}, customer=b.customer||{}, reference=clean(b.reference,40)
    if (!/^MRC-20\d{2}-[A-F0-9]{8}$/i.test(reference)) return res.status(400).json({error:'Référence de demande invalide.'})
    const required={name:clean(customer.name,120),phone:clean(customer.phone,40),email:clean(customer.email,160),city:clean(customer.city,120)}
    if (!required.name||!required.phone||!required.email||!required.city||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(required.email)) return res.status(400).json({error:'Coordonnées client incomplètes ou invalides.'})
    const quantity=Number(customer.quantity)
    if (!Number.isInteger(quantity)||quantity<1||quantity>999) return res.status(400).json({error:'Quantité invalide.'})
    const url=new URL(String(b.url||''))
    if (!url.hostname.endsWith('.private.blob.vercel-storage.com')||!url.pathname.startsWith('/slicer-results/')) return res.status(400).json({error:'Fichier privé invalide.'})
    const info=await head(url.toString())
    const pathname=String(info.pathname||'').replace(/^\/+ /,'').replace(/^\/+ /,'')
    const safePath=String(info.pathname||'').replace(/^\/+/, '')
    if (!safePath.startsWith('slicer-results/')||!safePath.endsWith('.gcode')||info.size>50*1024*1024) return res.status(400).json({error:'Fichier G-code non conforme.'})
    const fileName=clean(b.fileName||safePath.split('/').pop(),160)
    const downloadUrl=signedDownload(safePath,fileName)
    const lock=await put('slicer-requests/'+reference+'.json',JSON.stringify({reference,createdAt:new Date().toISOString(),status:'sending'}),{access:'private',addRandomSuffix:false,allowOverwrite:false,contentType:'application/json'})
    lockUrl=lock.url
    const details={
      model:clean(b.modelName||'Modèle non nommé',160),printer:clean(b.printer||'Non précisée',160),
      filament:clean(b.filament||'Non précisé',100),process:clean(b.process||'Non précisée',120),
      grams:Number.isFinite(Number(b.grams))?Number(b.grams).toFixed(1)+' g':'—',
      duration:Number.isFinite(Number(b.durationSeconds))?Math.round(Number(b.durationSeconds)/60)+' min':'—',
      layers:Number.isFinite(Number(b.layers))?String(Math.round(Number(b.layers))):'—',
      facebook:clean(customer.facebook,120),comment:clean(customer.comment,1500)
    }
    const html='<h2>Nouvelle demande d’estimation — MadaRC3D</h2><p><b>Référence :</b> '+esc(reference)+'<br><b>Client :</b> '+esc(required.name)+'<br><b>Téléphone :</b> '+esc(required.phone)+'<br><b>Email :</b> '+esc(required.email)+'<br><b>Facebook :</b> '+esc(details.facebook||'—')+'<br><b>Ville :</b> '+esc(required.city)+'<br><b>Quantité :</b> '+quantity+'</p><hr><h3>Paramètres techniques</h3><p><b>Modèle :</b> '+esc(details.model)+'<br><b>Imprimante :</b> '+esc(details.printer)+'<br><b>Filament :</b> '+esc(details.filament)+'<br><b>Qualité :</b> '+esc(details.process)+'<br><b>Poids estimé :</b> '+esc(details.grams)+'<br><b>Durée estimée :</b> '+esc(details.duration)+'<br><b>Couches :</b> '+esc(details.layers)+'</p><p><b>Commentaire :</b><br>'+esc(details.comment||'Aucun')+'</p><p><a href="'+esc(downloadUrl)+'">Télécharger le G-code (lien privé valable 7 jours)</a></p><p><b>Important :</b> estimation indicative, pas un devis final. Vérifiez le modèle, les paramètres et le G-code avant de confirmer un prix ou une impression.</p>'
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.MAIL_FROM||'MadaRC3D <onboarding@resend.dev>',to:[process.env.MAIL_TO],reply_to:required.email,subject:'Demande à vérifier '+reference+' — '+details.model,html})})
    const data=await response.json().catch(()=>({}))
    if (!response.ok) {console.error('Resend slicer notification failed:',data);await del(lockUrl).catch(()=>{});lockUrl=null;return res.status(502).json({error:'Notification administrateur impossible. Vous pouvez réessayer.'})}
    return res.status(200).json({ok:true,reference})
  } catch(error) {
    if (lockUrl) await del(lockUrl).catch(()=>{})
    if (error?.status===409||error?.code==='BLOB_ALREADY_EXISTS') return res.status(409).json({error:'Cette demande a déjà été envoyée. Ne recommencez pas.'})
    console.error('Slicer notification error:',error)
    return res.status(400).json({error:'Impossible de valider la demande. Vérifiez les informations et réessayez.'})
  }
}
