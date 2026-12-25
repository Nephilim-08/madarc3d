import { next } from '@vercel/functions';
const enc=new TextEncoder();
function dec(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))}
export default async function middleware(request){
 const path=new URL(request.url).pathname;
 if(path==='/acces.html'||path==='/api/login')return next();
 try{
  const token=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('taratasy_session='))?.slice('taratasy_session='.length);
  if(token&&process.env.SESSION_SECRET){
   const p=token.split('.');
   if(p.length===3){
    const key=await crypto.subtle.importKey('raw',enc.encode(process.env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['verify']);
    const valid=await crypto.subtle.verify('HMAC',key,dec(p[2]),enc.encode(p[0]+'.'+p[1]));
    const data=JSON.parse(new TextDecoder().decode(dec(p[1])));
    if(valid&&data.role==='admin'&&data.exp>Math.floor(Date.now()/1000))return next();
   }
  }
 }catch(e){}
 return Response.redirect(new URL('/acces.html',request.url),302);
}