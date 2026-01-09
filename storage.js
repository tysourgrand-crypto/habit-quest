// storage.js — robust localStorage with backup + compression (no deps)
import { fnv1a } from "./utils.js";

const KEY = "HQ_STATE_V1";
const KEY_BAK = "HQ_STATE_V1_BAK";

function hasCompressionStreams(){
  return typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";
}

async function gzipToBase64(str){
  const cs = new CompressionStream("gzip");
  const writer = cs.writable.getWriter();
  await writer.write(new TextEncoder().encode(str));
  await writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = "";
  const chunk = 0x8000;
  for(let i=0;i<bytes.length;i+=chunk){
    bin += String.fromCharCode(...bytes.subarray(i, i+chunk));
  }
  return btoa(bin);
}

async function gunzipFromBase64(b64){
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) bytes[i] = bin.charCodeAt(i);
  const ds = new DecompressionStream("gzip");
  const writer = ds.writable.getWriter();
  await writer.write(bytes);
  await writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new TextDecoder().decode(buf);
}

export async function encodePayload(jsonStr){
  if(hasCompressionStreams()){
    const data = await gzipToBase64(jsonStr);
    return { mode:"gz", data, sum: fnv1a(data) };
  }
  // fallback: plain
  return { mode:"plain", data: jsonStr, sum: fnv1a(jsonStr) };
}

export async function decodePayload(payload){
  if(!payload || !payload.data || !payload.sum) throw new Error("Bad payload");
  const check = fnv1a(payload.data);
  if(check !== payload.sum) throw new Error("Checksum mismatch");
  if(payload.mode === "gz"){
    if(!hasCompressionStreams()) throw new Error("No gzip support in this browser");
    const jsonStr = await gunzipFromBase64(payload.data);
    return jsonStr;
  }
  if(payload.mode === "plain") return payload.data;
  throw new Error("Unknown mode");
}

export function getRawSizes(){
  const a = localStorage.getItem(KEY);
  const b = localStorage.getItem(KEY_BAK);
  return {
    main: a ? a.length : 0,
    bak: b ? b.length : 0
  };
}

export async function saveState(stateObj){
  const jsonStr = JSON.stringify(stateObj);
  const payload = await encodePayload(jsonStr);
  const packed = JSON.stringify(payload);

  // backup previous packed
  const prev = localStorage.getItem(KEY);
  if(prev) localStorage.setItem(KEY_BAK, prev);

  localStorage.setItem(KEY, packed);

  // quick integrity check (parse + checksum)
  const verify = JSON.parse(localStorage.getItem(KEY));
  if(!verify || verify.sum !== payload.sum) throw new Error("Write verification failed");
}

export async function loadStateOrNull(){
  const packed = localStorage.getItem(KEY);
  if(!packed) return null;
  try{
    const payload = JSON.parse(packed);
    const jsonStr = await decodePayload(payload);
    return JSON.parse(jsonStr);
  }catch(e){
    // try backup
    const bak = localStorage.getItem(KEY_BAK);
    if(!bak) throw e;
    const payload = JSON.parse(bak);
    const jsonStr = await decodePayload(payload);
    const obj = JSON.parse(jsonStr);
    // restore backup into main
    localStorage.setItem(KEY, bak);
    return obj;
  }
}

export function clearAll(){
  localStorage.removeItem(KEY);
  localStorage.removeItem(KEY_BAK);
}

export function exportPacked(){
  return localStorage.getItem(KEY) || "";
}

export async function importPacked(packedStr){
  // validate + write as main (and set previous as backup)
  const payload = JSON.parse(packedStr);
  await decodePayload(payload); // throws if invalid
  const prev = localStorage.getItem(KEY);
  if(prev) localStorage.setItem(KEY_BAK, prev);
  localStorage.setItem(KEY, JSON.stringify(payload));
}
