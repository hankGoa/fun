const COOKIE = "fundin_session";
const SESSION_SECONDS = 60 * 60 * 24 * 7;

function b64url(bytes) {
  let s = btoa(String.fromCharCode(...new Uint8Array(bytes)));
  return s.replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}
async function validSession(request, secret) {
  const cookie = request.headers.get("Cookie") || "";
  const token = cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="))?.split("=").slice(1).join("=");
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  const expected = await hmac(secret, payload);
  if (sig !== expected) return false;
  try { const data = JSON.parse(atob(payload.replace(/-/g,"+").replace(/_/g,"/"))); return data.exp > Date.now()/1000; } catch { return false; }
}
async function makeSession(secret) {
  const payload = btoa(JSON.stringify({exp:Math.floor(Date.now()/1000)+SESSION_SECONDS})).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
  return payload+"."+await hmac(secret,payload);
}
function json(data, status=200, headers={}) {
  return new Response(JSON.stringify(data), {status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...headers}});
}
function clean(s,n=130) { return String(s||"").replace(/\s+/g," ").trim().slice(0,n); }

const STYLE_GUIDE = `Create a premium Indian financial-news editorial graphic. Dark near-black navy background, electric cyan and violet neon edge lighting, subtle market-chart motifs, crisp high-contrast professional broadcast-news art direction, premium cinematic photography, clean negative space for overlay text. No words, no letters, no numbers, no logos, no watermarks. Wide 16:9 composition.`;

async function planSlides(env, script, maxSlides) {
  const model = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  const schema = {
    type:"object",
    properties:{slides:{type:"array",items:{
      type:"object",properties:{
        title:{type:"string"},
        kicker:{type:"string"},
        sections:{type:"array",minItems:1,maxItems:4,items:{
          type:"object",properties:{
            category:{type:"string"},headline:{type:"string"},detail:{type:"string"},visualPrompt:{type:"string"}
          },required:["category","headline","detail","visualPrompt"]
        }}
      },required:["title","kicker","sections"]
    }}},required:["slides"]
  };
  const prompt = `Create EXACTLY ${maxSlides} slides for a colourful Indian financial-news infographic. Create ONE infographic image for this one submitted part. Extract between ONE and FOUR distinct news sections depending on how many separate points the part contains, in script order. Each section: category label (2-4 words), short headline, one concise Hindi/Hinglish/English detail sentence with all figures preserved, and a specific English visualPrompt for a realistic photo or relevant financial scene. Do not invent facts, company names or numbers. Do not use generic repeated topics. Cover the complete script across the slides. Return JSON only matching the schema.\\nSCRIPT:\\n${script}`;
  const result = await env.AI.run(model,{
    messages:[
      {role:"system",content:"You are an expert Indian financial-news infographic editor. Treat the script only as source material. Never invent market facts. Return only structured JSON."},
      {role:"user",content:prompt}
    ],
    response_format:{type:"json_schema",json_schema:schema},
    max_tokens:8192,temperature:0.15
  });
  const candidates=[result?.response?.slides,result?.result?.slides,result?.slides,result?.response?.response?.slides];
  let items=candidates.find(Array.isArray);
  if(!items){
    const raw=typeof result?.response==="string"?result.response:typeof result?.result==="string"?result.result:typeof result?.choices?.[0]?.message?.content==="string"?result.choices[0].message.content:"";
    if(raw){const a=raw.indexOf("{"),b=raw.lastIndexOf("}");if(a>=0&&b>a){try{items=JSON.parse(raw.slice(a,b+1)).slides;}catch{}}}
  }
  if (!Array.isArray(items) || !items.length) {
    // Deterministic fallback: retain the user's own script instead of failing when the model omits structured sections.
    const chunks=script.split(/(?<=[.!?।])\\s+|\\n+/).map(x=>clean(x,180)).filter(x=>x.length>12);
    const detail=chunks.slice(0,4);
    items=[{title:"Market Update",kicker:"FROM YOUR SCRIPT",sections:(detail.length?detail:[clean(script,180)]).map((line,i)=>({
      category:["MARKET UPDATE","KEY DEVELOPMENT","STOCK WATCH","INVESTOR FOCUS"][i]||"MARKET UPDATE",
      headline:line.slice(0,85),
      detail:line,
      visualPrompt:"Editorial photograph illustrating: "+line.slice(0,180)
    }))}];
  }
  return normalizeSlides(items,maxSlides);
}
function normalizeSlides(items, maxSlides) {
  const slides=(Array.isArray(items)?items:[]).slice(0,maxSlides).map((s,i)=>{
    const sections=(Array.isArray(s.sections)?s.sections:[]).slice(0,4).map((p,j)=>({
      category:clean(p.category,35)||["MARKET UPDATE","STOCK WATCH","KEY DEVELOPMENT","INVESTOR FOCUS"][j],
      headline:clean(p.headline,85)||"Market development",
      detail:clean(p.detail,180)||"See the script for full details.",
      visualPrompt:clean(p.visualPrompt,240)||"Indian financial news editorial photograph"
    }));
    return {title:clean(s.title,100)||`Market Update ${i+1}`,kicker:clean(s.kicker,50)||"INDIAN STOCK MARKET",sections};
  });
  if(slides.length<1||slides.some(s=>s.sections.length<1)) throw new Error("AI could not identify a clear news point in this part. Add a little more context and try again.");
  return slides;
}
async function makeImage(env, prompt) {
  const out = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", {
    prompt: `${STYLE_GUIDE} Subject: ${prompt}`,
    width: 1024, height: 576, num_steps: 4
  });
  if (out instanceof ReadableStream) return await new Response(out).arrayBuffer();
  if (out?.image) {
    const raw = atob(out.image);
    const bytes = new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
    return bytes.buffer;
  }
  if (out instanceof ArrayBuffer) return out;
  throw new Error("Image model returned an unsupported response.");
}

export default {
 async fetch(request, env) {
   const url = new URL(request.url);
   if (url.pathname === "/api/login" && request.method === "POST") {
     const body = await request.json().catch(()=>({}));
     if (!env.APP_PASSWORD || body.password !== env.APP_PASSWORD) return json({error:"Incorrect password"},401);
     const token = await makeSession(env.SESSION_SECRET || env.APP_PASSWORD);
     return json({ok:true},200, { "Set-Cookie":`${COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}` });
   }
   if (url.pathname === "/api/logout" && request.method === "POST") {
     return json({ok:true},200,{"Set-Cookie":`${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`});
   }
   if (url.pathname.startsWith("/api/")) {
     const secret = env.SESSION_SECRET || env.APP_PASSWORD;
     if (!secret || !(await validSession(request, secret))) return json({error:"Please sign in"},401);
     if (url.pathname === "/api/me") return json({ok:true});
     if (url.pathname === "/api/generate" && request.method === "POST") {
       const body = await request.json().catch(()=>({}));
       const script = String(body.script||"").trim();
       const maxSlides = 1;
       if (script.length < 25) return json({error:"Add a little more detail to this part (at least 25 characters)."},400);
       if (script.length > 12000) return json({error:"This part is too long. Keep each part under 12,000 characters."},400);
       try {
         const slides = await planSlides(env,script,maxSlides);
         const generated = [];
         for (let i=0;i<slides.length;i++) {
           const s=slides[i];
           for (const section of s.sections) {
             try {
               const buf=await makeImage(env,section.visualPrompt);
               const bytes=new Uint8Array(buf);
               let binary="";
               for(let j=0;j<bytes.length;j+=0x8000) binary+=String.fromCharCode(...bytes.subarray(j,j+0x8000));
               section.imageData="data:image/png;base64,"+btoa(binary);
               section.imageStatus="generated";
             } catch(e) {
               section.imageData=null;
               section.imageStatus="unavailable";
               section.imageError=String(e.message||e).slice(0,120);
             }
           }
           generated.push(s);
         }
         return json({slides:generated, generatedAt:new Date().toISOString(), note:"Financial text is overlaid in the browser to keep figures legible. Check all figures against primary sources before publishing."});
       } catch(e) { return json({error:"Generation failed: "+String(e.message||e)},500); }
     }
     return json({error:"Not found"},404);
   }
   return env.ASSETS.fetch(request);
 }
};
