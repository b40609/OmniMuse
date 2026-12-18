// Private, content-addressed originals. Never serve files by user-provided path.
import {createHash} from 'node:crypto';
import {existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync} from 'node:fs';
import {join, isAbsolute} from 'node:path';
import {PolicyError} from './policy.mjs';

const fail=message=>{throw new PolicyError('revision-refused',message);};
const digest=data=>createHash('sha256').update(data).digest('hex');
const keyPattern=/^[a-f0-9]{64}$/;
const signatures={
  'application/pdf':['pdf','255044462d'],
  'image/png':['png','89504e470d0a1a0a'],
  'image/jpeg':['jpg','ffd8ff'],
  'image/webp':['webp','52494646'],
  'audio/mpeg':['mp3','494433'],
  'audio/wav':['wav','52494646'],
  'video/mp4':['mp4','66747970'],
  'text/plain':['txt'],'text/csv':['csv'],'text/markdown':['md'],
  'application/json':['json'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':['docx','504b0304'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':['xlsx','504b0304'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':['pptx','504b0304'],
};
export function decodeOriginal(mime,base64) {
  const type=Object.hasOwn(signatures,mime) && signatures[mime];
  if (!type || typeof base64!=='string' || !base64.length || base64.length>240000)
    fail('原檔格式不支援或超過單檔 180,000 位元組。');
  const bytes=Buffer.from(base64,'base64');
  if (bytes.toString('base64')!==base64) fail('原檔編碼無效。');
  const [ext,magic]=type;
  const offset=ext==='mp4'?4:0;
  if (magic && !bytes.subarray(offset,offset+8).toString('hex').startsWith(magic)) fail('原檔類型不符。');
  if ((ext==='webp'||ext==='wav') && bytes.subarray(8,12).toString()!==(ext==='wav'?'WAVE':'WEBP'))
    fail('原檔類型不符。');
  if (!magic) {
    try {
      const content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      if (content.includes('\0')) throw Error();
      if (ext==='json') JSON.parse(content);
    } catch {fail('文字原檔編碼或格式無效。');}
  }
  return {bytes,ext,sha256:digest(bytes)};
}

export class OriginalStore {
  constructor(dataDir,{directory,limitBytes=128*1024*1024,reviewDays=90}={}) {
    if ((directory && !isAbsolute(directory)) || !Number.isSafeInteger(limitBytes) || limitBytes<1 ||
        !Number.isSafeInteger(reviewDays) || reviewDays<1 || reviewDays>36500) fail('請核對原件目錄、容量與保留期限。');
    this.root=join(directory||dataDir,'omnimuse-originals');
    this.external=!!directory;
    this.limitBytes=limitBytes;
    this.reviewDays=reviewDays;
  }
  usage(now=Date.now()) {
    const result={external:this.external,limitBytes:this.limitBytes,reviewDays:this.reviewDays,bytes:0,count:0,review:0};
    if (!existsSync(this.root)) return result;
    for (const key of readdirSync(this.root).filter(k=>keyPattern.test(k))) {
      const st=lstatSync(join(this.root,key));
      if (!st.isFile()) continue;
      result.bytes+=st.size;
      result.count++;
      if (now-st.mtimeMs>=this.reviewDays*86400000) result.review++;
    }
    return result;
  }
  save(items) {
    if (!items.length) return;
    const unique=new Map(items.map(x=>[x.sha256,x]));
    const missing=[];
    for (const [key,item] of unique) {
      if (existsSync(join(this.root,key))) this.read(key);
      else if (existsSync(join(this.root,'archive',key))) fail('相同原件已封存，請先取回再交件。');
      else missing.push(item);
    }
    if (!missing.length) return;
    if (this.usage().bytes+missing.reduce((sum,x)=>sum+x.bytes.length,0)>this.limitBytes)
      fail('原件空間不足，未完成交件。請先核對容量或改用文字摘要。');
    mkdirSync(this.root,{recursive:true,mode:0o700});
    for (const item of missing) writeFileSync(join(this.root,item.sha256),item.bytes,{flag:'wx',mode:0o600});
  }
  // Archival is reversible. Only the active set counts towards the configured
  // working quota. Archive bytes are reported separately and still occupy disk.
  inventory(key,now=Date.now()) {
    if (!keyPattern.test(key)) fail('原件索引無效。');
    const path=join(this.root,key);
    const archived=join(this.root,'archive',key);
    const active=existsSync(path);
    if (!active && !existsSync(archived)) return {missing:true};
    const stat=lstatSync(active?path:archived);
    if (!stat.isFile()) fail('原件不是一般檔案。');
    return {archived:!active,bytes:stat.size,due:active && now-stat.mtimeMs>=this.reviewDays*86400000};
  }
  relocate(key,archive) {
    const info=this.inventory(key);
    if (info.missing || info.archived===archive) fail('原件狀態已變更。');
    this.read(key,true);
    if (!archive && this.usage().bytes+info.bytes>this.limitBytes) fail('可用容量不足。');
    const active=join(this.root,key);
    const cold=join(this.root,'archive',key);
    if (existsSync(archive?cold:active)) fail('目的位置已有同一份原件，未覆寫。');
    mkdirSync(join(this.root,'archive'),{recursive:true,mode:0o700});
    renameSync(archive?active:cold,archive?cold:active);
  }
  read(key,includeArchive=false) {
    if (typeof key!=='string' || !keyPattern.test(key)) fail('原件索引無效。');
    const path=includeArchive && !existsSync(join(this.root,key)) ? join(this.root,'archive',key) : join(this.root,key);
    if (!existsSync(path) || !lstatSync(path).isFile() || lstatSync(path).size>180000)
      fail('原件不存在或儲存位置不可用。');
    const bytes=readFileSync(path);
    if (digest(bytes)!==key) fail('原件內容已變更，請核對備份。');
    return bytes;
  }
}
