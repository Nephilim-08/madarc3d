import { createSlicerClient } from 'three-slicer/client'
import { printerKeys, printerSettings, printerDefaultPreset, printersByVendor, processPresets, filamentPresets, deriveKernelParams, settingScalar } from 'three-slicer/settings'
import { loadModel } from 'three-slicer/viewer/loaders'

export async function loadCatalog() {
  const [processApi, filamentApi] = await Promise.all([processPresets(), filamentPresets()])
  const printers = Object.entries(printersByVendor).flatMap(([vendor, entries]) => Object.keys(entries).map(name => ({ vendor, name })))
  return { printers, processApi, filamentApi,
    processesFor: p => processApi.listFor(p),
    materialsFor: p => filamentApi.recommendedFor(p).length ? filamentApi.recommendedFor(p) : filamentApi.listFor(p),
    defaultProcessFor: p => printerDefaultPreset(p) || processApi.listFor(p)[0] || '' }
}
const without = (source, keys) => { const next = { ...source }; for (const key of keys) delete next[key]; return next }
export function buildSettings(catalog, { printer, process, filament }) {
  const machine = printerSettings(printer)
  if (!machine) throw new Error('Profil imprimante introuvable dans le catalogue.')
  let settings = { ...without({}, printerKeys), ...machine }
  const p = catalog.processApi.settingsFor(process)
  if (!p) throw new Error('Profil de qualité indisponible.')
  settings = { ...without(settings, catalog.processApi.keys), ...p }
  const f = catalog.filamentApi.settingsFor(filament)
  if (!f) throw new Error('Profil de filament indisponible.')
  return { ...without(settings, catalog.filamentApi.keys), ...f }
}
export async function prepareModel(file) {
  const objects = await loadModel(file.name, await file.arrayBuffer())
  if (!objects.length) throw new Error('Aucune géométrie trouvée dans ce fichier.')
  const modelPos = new Float32Array(objects.reduce((n, o) => n + o.modelPos.length, 0))
  let offset = 0
  for (const o of objects) { modelPos.set(o.modelPos, offset); offset += o.modelPos.length }
  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity
  for (let i=0;i<modelPos.length;i+=3) { const x=modelPos[i],y=modelPos[i+1],z=modelPos[i+2]; minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z) }
  return { modelPos, triangles:modelPos.length/9, size:{x:maxX-minX,y:maxY-minY,z:maxZ-minZ}, min:{x:minX,y:minY,z:minZ} }
}
function toBinarySTL(model) {
  const {modelPos,size,min}=model, dx=-(min.x+size.x/2),dy=-(min.y+size.y/2),dz=-min.z, triangles=modelPos.length/9
  const view=new DataView(new ArrayBuffer(84+triangles*50)); view.setUint32(80,triangles,true)
  for(let t=0;t<triangles;t++){const i=t*9,o=84+t*50,a=[modelPos[i]+dx,modelPos[i+1]+dy,modelPos[i+2]+dz],b=[modelPos[i+3]+dx,modelPos[i+4]+dy,modelPos[i+5]+dz],c=[modelPos[i+6]+dx,modelPos[i+7]+dy,modelPos[i+8]+dz],u=b.map((v,j)=>v-a[j]),v=c.map((x,j)=>x-a[j]),n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],len=Math.hypot(...n)||1;n.forEach((x,j)=>view.setFloat32(o+j*4,x/len,true));[...a,...b,...c].forEach((x,j)=>view.setFloat32(o+12+j*4,x,true))}
  return new Uint8Array(view.buffer)
}
export function makeEstimator(makeWorker) {
  const client=createSlicerClient(makeWorker?.())
  return { warmup:()=>client.warmup(), async slice(model,settings,onProgress) {
    const r=await client.slice(toBinarySTL(model),deriveKernelParams(settings),{onProgress})
    if(r.error) throw new Error(r.error)
    if(r.stats.over_bed_model || r.warnings?.includes('over_bed_model')) throw new Error('Le modèle dépasse le volume imprimable du profil choisi.')
    if(!r.gcode?.trim()) throw new Error('Le slicer n’a produit aucun G-code.')
    const mm=Number(r.stats.filament_mm||0),d=Number(settingScalar(settings,'filament_diameter')??1.75),density=Number(settingScalar(settings,'filament_density')??1.24)
    return {gcode:r.gcode,grams:mm*Math.PI*(d/2)**2*density/1000,seconds:Number(r.stats.time_estimate||0),layers:Number(r.stats.layers||0),warnings:r.warnings||[]}
  }, close:()=>client.terminate() }
}
