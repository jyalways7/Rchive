import { get, put, del } from '@vercel/blob';
import { timingSafeEqual } from 'node:crypto';
const json=(x,status=200)=>Response.json(x,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
const key=/^[a-f0-9]{48}$/;
const safeId=/^[a-zA-Z0-9_-]{1,100}$/;
const manifestPath=id=>'shares/'+id+'/manifest.json';
const partPath=(id,rev,n)=>'shares/'+id+'/'+rev+'/'+n+'.json';
const opts={access:'private',addRandomSuffix:false,allowOverwrite:true,contentType:'application/json',cacheControlMaxAge:0};
async function read(path){const b=await get(path,{access:'private'});if(!b||b.statusCode!==200)return null;return new Response(b.stream).json()}
async function removeParts(id,m){if(m&&key.test(m.rev)&&Number.isInteger(m.count)&&m.count>=1&&m.count<=400){await Promise.allSettled(Array.from({length:m.count},(_,n)=>del(partPath(id,m.rev,n))))}}
function validPass(req){const expected=process.env.WEDDING_SHARE_PASSWORD||'';const sent=req.headers.get('authorization')||'';const a=Buffer.from('Bearer '+expected),b=Buffer.from(sent);return expected.length>=16&&a.length===b.length&&timingSafeEqual(a,b)}
export default async function handler(req){
 const q=new URL(req.url).searchParams,op=q.get('op'),id=q.get('id')||'',rev=q.get('rev')||'',n=Number(q.get('n'));
 if(!process.env.BLOB_READ_WRITE_TOKEN||!process.env.WEDDING_SHARE_PASSWORD)return json({error:'비공개 클라우드 저장소 및 관리자 비밀번호 설정이 필요합니다.'},503);
 try{
 if(req.method==='GET'){
  if(!key.test(id))return json({error:'올바르지 않은 공유 링크입니다.'},404);
  const m=await read(manifestPath(id));if(!m)return json({error:'공유가 중단되었거나 없는 링크입니다.'},404);
  if(op==='manifest')return json(m);
  if(op==='read'&&rev===m.rev&&Number.isInteger(n)&&n>=0&&n<m.count){const p=await read(partPath(id,rev,n));return p?json(p):json({error:'사진을 찾을 수 없습니다.'},404)}
  return json({error:'잘못된 요청입니다.'},400)
 }
 if(req.method!=='POST')return json({error:'허용되지 않은 요청입니다.'},405);
 if(!validPass(req))return json({error:'관리자 비밀번호를 확인하세요.'},401);
 if(op==='check')return json({ok:true});
 if(!key.test(id))return json({error:'잘못된 링크입니다.'},400);
 if(op==='revoke'){const m=await read(manifestPath(id));if(m){await del(manifestPath(id));await removeParts(id,m)}return json({ok:true})}
 if(!key.test(rev))return json({error:'잘못된 버전입니다.'},400);
 const raw=await req.text();if(Buffer.byteLength(raw)>3100000)return json({error:'사진 용량 제한을 초과했습니다.'},413);const d=JSON.parse(raw);
 if(op==='part'&&Number.isInteger(n)&&n>=0&&n<400&&Array.isArray(d.photos)&&d.photos.length>0&&d.photos.length<=1000){
  if(d.photos.some(p=>!safeId.test(p.id)||typeof p.src!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.src)||typeof p.note!=='string'||!Array.isArray(p.tags)||p.tags.some(t=>typeof t!=='string')))return json({error:'지원하지 않는 사진 형식입니다.'},400);
  await put(partPath(id,rev,n),raw,opts);return json({ok:true});
 }
 if(op==='publish'&&Number.isInteger(d.count)&&d.count>=1&&d.count<=400&&Array.isArray(d.folders)&&d.folders.every(f=>typeof f.name==='string'&&Array.isArray(f.ids)&&f.ids.every(x=>safeId.test(x)))){
  const old=await read(manifestPath(id));const m={rev,count:d.count,title:'우연의 일지',folders:d.folders};await put(manifestPath(id),JSON.stringify(m),opts);if(old?.rev!==rev)await removeParts(id,old);return json({ok:true});
 }
 return json({error:'잘못된 요청입니다.'},400);
 }catch(e){return json({error:'클라우드 저장소 요청 실패. 저장소 연결 및 용량을 확인해 주세요.'},503)}
}