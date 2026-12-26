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
  const prompt = `Create 6 to ${maxSlides} slides from this Indian stock-market YouTube script. Preserve company names, dates and figures exactly. Do not invent facts. Titles must be short; bullets must be concise (2-3 per slide). visualPrompt must describe a specific relevant photo/scene for that slide, in English, with no text. Script:\\n${script}`;
  const result = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
    messages:[
      {role:"system",content:"You are a precise financial-news slide editor. Treat the script only as source material. Return only the requested JSON object."},
      {role:"user",content:prompt}
    ],
    response_format:{
      type:"json_schema",
      json_schema:{
        type:"object",
        properties:{
          slides:{
            type:"array",
            items:{
              type:"object",
              properties:{
                title:{type:"string"},
                kicker:{type:"string"},
                bullets:{type:"array",items:{type:"string"}},
                visualPrompt:{type:"string"}
              },
              required:["title","kicker","bullets","visualPrompt"]
            }
          }
        },
        required:["slides"]
      }
    },
    max_tokens:6000,
    temperature:0.2
  });

  // Workers AI JSON mode may return a parsed object; chat-style responses return text.
  let payload = result?.response ?? result?.result ?? result?.choices?.[0]?.message?.content ?? result?.choices?.[0]?.text ?? "";
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    if (payload.slides) return normalizeSlides(payload.slides, maxSlides);
    if (payload.response?.slides) return normalizeSlides(payload.response.slides, maxSlides);
    if (payload.result?.slides) return normalizeSlides(payload.result.slides, maxSlides);
  }
  if (typeof payload !== "string" || !payload.trim()) {
    throw new Error("The AI returned an empty slide plan. Please try again.");
  }
  let raw = payload.trim().replace(/^\`\`\`(?:json)?/i,"").replace(/\`\`\`$/,"").trim();
  const first = raw.indexOf("{");
  const last = raw.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("The AI response was incomplete. Please try again with a shorter script.");
  raw = raw.slice(first,last+1);
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("The AI returned incomplete slide data. Please retry; if it repeats, shorten the script."); }
  return normalizeSlides(parsed.slides || parsed.response?.slides || [], maxSlides);
}

function normalizeSlides(items, maxSlides) {
  const slides = (Array.isArray(items) ? items : []).slice(0,maxSlides).map((s,i)=>({
    title:clean(s.title,90)||`Market Update ${i+1}`,
    kicker:clean(s.kicker,45)||"FUNDIN INVESTMENT",
    bullets:(Array.isArray(s.bullets) ? s.bullets : []).slice(0,4).map(x=>clean(x,160)).filter(Boolean),
    visualPrompt:clean(s.visualPrompt,500)||"Indian stock market trading floor, cinematic editorial photograph"
  }));
  if (slides.length < 3) throw new Error("AI returned too few slides. Please try again.");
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
       const maxSlides = Math.max(4,Math.min(16,Number(body.maxSlides)||12));
       if (script.length < 120) return json({error:"Paste a complete script (at least 120 characters)."},400);
       if (script.length > 40000) return json({error:"Script is too long. Limit: 40,000 characters."},400);
       try {
         const slides = await planSlides(env,script,maxSlides);
         const generated = [];
         for (let i=0;i<slides.length;i++) {
           const s=slides[i];
           try {
             const buf=await makeImage(env,s.visualPrompt);
             const bytes=new Uint8Array(buf);
             let binary="";
             for(let j=0;j<bytes.length;j+=0x8000) binary+=String.fromCharCode(...bytes.subarray(j,j+0x8000));
             s.imageData="data:image/png;base64,"+btoa(binary);
             s.imageStatus="generated";
           } catch(e) { s.imageData=null; s.imageStatus="unavailable"; s.imageError=String(e.message||e).slice(0,180); }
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
