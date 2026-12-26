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
function clean(s,n=130) { return String(s||"").replace(/```[\s\S]*?```/g," ").replace(/^\s{0,3}#{1,6}\s*/gm,"").replace(/\*\*|__|\*|_|~~|`/g,"").replace(/\s+/g," ").trim().slice(0,n); }

const STYLE_GUIDE = `Create a photorealistic premium editorial photograph for a leading Indian business-news channel. High-end commercial photography, authentic Indian financial-market context, dramatic but natural studio lighting, rich realistic textures, clear focal subject, sophisticated composition, strong depth, crisp details, cinematic color grading, visually striking and specific to the requested news. Compose as a wide 16:9 photograph with the important subject centered and readable when cropped into a horizontal strip. Absolutely no text, typography, letters, numbers, charts with fake values, logos, watermarks, borders, UI, or collage.`;

async function planSlides(env, script, maxSlides) {
  const model = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  const schema = {
    type:"object",
    properties:{slides:{type:"array",items:{
      type:"object",properties:{
        title:{type:"string"},
        kicker:{type:"string"},
        sections:{type:"array",minItems:1,maxItems:6,items:{
          type:"object",properties:{
            category:{type:"string"},headline:{type:"string"},detail:{type:"string"},visualPrompt:{type:"string"}
          },required:["category","headline","detail","visualPrompt"]
        }}
      },required:["title","kicker","sections"]
    }}},required:["slides"]
  };
  const prompt = `Create EXACTLY ${maxSlides} infographic slide for an Indian financial-news channel. The script is SOURCE MATERIAL, not copy to paste verbatim.
EDITORIAL EXTRACTION RULES:
- Extract only actual news, market movements, company announcements, sector developments, data and investor-relevant facts.
- IGNORE greetings, presenter introductions, channel welcomes, date announcements, subscribe/like requests, transitions, sign-offs and promotional calls-to-action. Never turn these into a news section.
- Do not use phrases such as "Namaskar doston", "welcome", "aaj hum", "video ko end tak dekhiye" as headlines or details.
- Create 4 to 6 distinct sections when the source contains enough factual points; otherwise create only the number of genuine points available. Never pad with generic "Key market development".
- Every section must cover a DIFFERENT factual point in the original script order. No repeated categories, headlines or details.
- Preserve all stock names, company names, figures, percentages, dates and currency exactly as stated. Do not invent facts or numbers.
- Each category: concise 2-3 word label. Each headline: concise, specific, maximum 7 words. Each detail: one clear Hindi/Hinglish sentence, maximum 18 words, with key figures preserved.
- visualPrompt: specific English editorial-photo prompt describing the actual subject, company/sector or market event. No generic businessman, presenter, handshake or abstract arrows unless the story is actually about that.
- If no real financial-news fact exists in the script, return one section with headline "No news item found" and detail "Add a factual market or company update to generate this slide."
Return JSON only matching the schema.
SCRIPT:
${script}`;
  const result = await env.AI.run(model,{
    messages:[
      {role:"system",content:"You are a strict financial-news editor. Ignore presenter greetings and promotional language. Extract only distinct factual news points. Never fabricate facts, duplicate content, or use generic filler. Return only structured JSON."},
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
  // Reject presenter copy even when the model ignores the editorial instructions.
  const isIntro = value => /namaskar|नमस्कार|स्वागत है|welcome to|hello friends|hi friends|doston|दोस्तों|aaj hum|आज हम|video ko|वीडियो को|like and subscribe|subscribe kare|अंत तक|end tak|informative episode|शानदार और इन्फॉर्मेटिव/i.test(String(value||""));
  items = items.map(slide => ({
    ...slide,
    sections: (Array.isArray(slide.sections)?slide.sections:[]).filter(p =>
      !isIntro([p.category,p.headline,p.detail].join(" ")) &&
      !/^(market development|key market development|market update|news update)$/i.test(clean(p.headline,100))
    )
  }));
  // If the model returns only an introduction or one generic card, derive cards from
  // factual sentences in the user's source rather than filling with invented filler.
  const usable = (items[0]?.sections||[]);
  if (usable.length < 2) {
    const sentences = script.split(/(?<=[.!?।])\\s+|\\n+/)
      .map(x=>clean(x,260)).filter(x=>x.length>28 && !isIntro(x) &&
        !/^(namaskar|नमस्कार|welcome|स्वागत|hello|subscribe|like)/i.test(x));
    const facts = sentences.filter(x=>/\\d|%|₹|\\b(nifty|sensex|bank nifty|bse|nse|stock|shares|market|solar|ev|ipo|buyback|rupee|fii|dii|company|ltd|limited|profit|loss|revenue|results|earnings|gold|silver|crude|rate|rbi|sebi)\\b|शेयर|बाजार|गिरावट|तेजी|करोड़|लाख|रुपये|निवेशक|कंपनी|मुनाफा|घाटा|निफ्टी|सेंसेक्स|विदेशी निवेशक/i.test(x));
    if (facts.length > usable.length) {
      const categories=["MARKET MOVE","STOCK WATCH","SECTOR UPDATE","INVESTOR FLOW"];
      items[0] = {...(items[0]||{}),title:"Indian Stock Market Today",kicker:"FUNDiN INVESTMENT",
        sections:facts.slice(0,6).map((line,i)=>({
          category:categories[i]||"MARKET NEWS",
          headline:line.length>78?line.slice(0,75).replace(/\\s+\\S*$/,"")+"…":line,
          detail:line,
          visualPrompt:"A specific realistic editorial photograph illustrating this financial news fact: "+line+". Use relevant Indian stock exchange, industry, company facility, product, solar panels, electric vehicle, currency or trading floor imagery as appropriate. No presenter, no portrait, no text."
        }))
      };
    }
  }
  return normalizeSlides(items,maxSlides);
}
function normalizeSlides(items, maxSlides) {
  const slides=(Array.isArray(items)?items:[]).slice(0,maxSlides).map((s,i)=>{
    const sections=(Array.isArray(s.sections)?s.sections:[]).slice(0,6).map((p,j)=>({
      category:clean(p.category,35)||["MARKET UPDATE","STOCK WATCH","KEY DEVELOPMENT","INVESTOR FOCUS"][j],
      headline:clean(p.headline,85)||"Market development",
      detail:clean(p.detail,180)||"See the script for full details.",
      visualPrompt:clean(p.visualPrompt,240)||"Indian financial news editorial photograph"
    }));
    const rawTitle=clean(s.title,100);
    const titleIsGeneric=!rawTitle || /^(market update|indian stock market|stock market today|daily market update)$/i.test(rawTitle);
    const lead=sections.find(p=>p.headline)?.headline;
    return {title:titleIsGeneric?(lead||"Indian Stock Market Today"):rawTitle,kicker:clean(s.kicker,50)||"INDIAN STOCK MARKET",sections};
  });
  if(slides.length<1||slides.some(s=>s.sections.length<1)) throw new Error("AI could not identify a clear news point in this part. Add a little more context and try again.");
  return slides;
}
function imageMimeFromBase64(value) {
  if (value.startsWith("/9j/")) return "image/jpeg";
  if (value.startsWith("iVBOR")) return "image/png";
  if (value.startsWith("UklGR")) return "image/webp";
  return "application/octet-stream";
}
function bytesToDataUri(bytes) {
  let binary = "";
  for (let i=0;i<bytes.length;i+=0x8000) binary += String.fromCharCode(...bytes.subarray(i,i+0x8000));
  const encoded = btoa(binary);
  const mime = bytes[0]===0xff && bytes[1]===0xd8 ? "image/jpeg" :
    bytes[0]===0x89 && bytes[1]===0x50 ? "image/png" :
    bytes[0]===0x52 && bytes[1]===0x49 ? "image/webp" : "application/octet-stream";
  if (mime==="application/octet-stream") throw new Error("Image model returned an unknown image format.");
  return `data:${mime};base64,${encoded}`;
}
async function imageDataUri(out) {
  if (out?.image && typeof out.image === "string") {
    const mime=imageMimeFromBase64(out.image);
    if (mime==="application/octet-stream") throw new Error("Image model returned an unknown base64 image format.");
    return `data:${mime};base64,${out.image}`;
  }
  if (out instanceof ReadableStream) return bytesToDataUri(new Uint8Array(await new Response(out).arrayBuffer()));
  if (out instanceof ArrayBuffer) return bytesToDataUri(new Uint8Array(out));
  throw new Error("Image model returned an unsupported response.");
}
async function runFluxMultipart(env, model, prompt, options={}) {
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("width", String(options.width || 768));
  form.append("height", String(options.height || 432));
  if (options.steps) form.append("steps", String(options.steps));
  if (options.guidance) form.append("guidance", String(options.guidance));
  form.append("seed", String(Math.floor(Math.random() * 2147483647)));
  // Cloudflare's documented multipart binding pattern uses a Request body.
  const serialized = new Request("https://workers-ai-multipart.invalid/", { method:"POST", body:form });
  const out = await env.AI.run(model, {
    multipart: {
      body: serialized.body,
      contentType: serialized.headers.get("content-type") || "multipart/form-data"
    }
  });
  return await imageDataUri(out);
}
function stripHtml(value) {
  return String(value||"").replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/\\s+/g," ").trim();
}
async function commonsImage(prompt) {
  const terms=clean(prompt,180).replace(/[^a-zA-Z0-9\\s-]/g," ").split(/\\s+/).filter(w=>w.length>2).slice(0,9).join(" ");
  if(!terms) throw new Error("No useful search terms for photo fallback.");
  const api=new URL("https://commons.wikimedia.org/w/api.php");
  api.searchParams.set("action","query");
  api.searchParams.set("generator","search");
  api.searchParams.set("gsrsearch", "filetype:bitmap "+terms);
  api.searchParams.set("gsrnamespace","6");
  api.searchParams.set("gsrlimit","10");
  api.searchParams.set("prop","imageinfo");
  api.searchParams.set("iiprop","url|mime|size|extmetadata");
  api.searchParams.set("iiurlwidth","1200");
  api.searchParams.set("format","json");
  const search=await fetch(api.toString(),{headers:{"User-Agent":"FunDinAI/1.0 (financial infographic generator)"}});
  if(!search.ok) throw new Error("Wikimedia Commons search failed ("+search.status+").");
  const data=await search.json();
  const pages=Object.values(data?.query?.pages||{});
  const allowed=pages.map(p=>({page:p,info:p.imageinfo?.[0]})).filter(x=>{
    const info=x.info,license=stripHtml(info?.extmetadata?.LicenseShortName?.value||"").toLowerCase();
    return info && /^image\/(jpeg|png|webp)$/i.test(info.mime||"") && (info.width||0)>=800 &&
      (!license.includes("nc") && !license.includes("nd") && (license.includes("cc by") || license.includes("cc0") || license.includes("public domain") || license.startsWith("pd")));
  });
  for(const item of allowed.slice(0,5)){
    const info=item.info, imageUrl=info.thumburl||info.url;
    if(!imageUrl) continue;
    try{
      const response=await fetch(imageUrl,{headers:{"User-Agent":"FunDinAI/1.0"}});
      if(!response.ok) continue;
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(bytes.length<12000 || bytes.length>8*1024*1024) continue;
      const artist=stripHtml(info.extmetadata?.Artist?.value||info.extmetadata?.Credit?.value||"Unknown author");
      const license=stripHtml(info.extmetadata?.LicenseShortName?.value||"License details");
      const title=String(item.page.title||"").replace(/^File:/,"");
      const sourcePage="https://commons.wikimedia.org/wiki/"+encodeURIComponent(title.replace(/ /g,"_"));
      return {data:bytesToDataUri(bytes),credit:artist+" · "+license,source:sourcePage};
    }catch{}
  }
  throw new Error("No suitably licensed, high-resolution Commons photograph matched this topic.");
}
async function makeImage(env, prompt) {
  const fullPrompt = `${STYLE_GUIDE}
Create a single premium editorial photograph, NOT an infographic and NOT a collage.
News subject: ${clean(prompt, 700)}.
Visual direction: authentic Indian business and financial journalism, show the actual company, product, industrial facility, exchange building, solar farm, EV, currency, commodity or market environment relevant to the news. Prefer objects, architecture, products and real-world business scenes over people. Never show a news presenter, talking-head portrait, generic businessman or random person unless the factual story is specifically about that person. Premium Reuters/Bloomberg-style editorial photography, sophisticated composition, controlled cinematic lighting, crisp focal subject, realistic materials, subtle depth of field.
Composition: landscape 16:9, one dominant subject, clear visual hierarchy, leave some uncluttered negative space, avoid tiny objects and busy backgrounds.
Strict exclusions: no text, no letters, no numbers, no fake charts, no logos, no watermark, no borders, no UI, no split-screen, no collage, no four-panel layout, no news presenter, no talking-head portrait, no generic businessman, no random person, no generic stock-photo handshake, no random money flying in the air.`;
  const errors = [];
  // Quality-first primary: FLUX.2 Dev supports more inference steps and is documented
  // by Cloudflare as its high-fidelity, highly realistic image model.
  try {
    return await runFluxMultipart(env, "@cf/black-forest-labs/flux-2-dev", fullPrompt, {
      width: 768, height: 432, steps: 25, guidance: 4
    });
  } catch (e) {
    errors.push("FLUX.2 Dev: " + String(e.message || e).slice(0, 100));
  }
  // Better-quality distilled fallback. It runs at its fixed four-step setting.
  try {
    return await runFluxMultipart(env, "@cf/black-forest-labs/flux-2-klein-9b", fullPrompt, {
      width: 768, height: 432
    });
  } catch (e) {
    errors.push("FLUX.2 Klein 9B: " + String(e.message || e).slice(0, 100));
  }
  // Lowest-cost fallback keeps generation available if the higher quality models fail.
  try {
    return await runFluxMultipart(env, "@cf/black-forest-labs/flux-2-klein-4b", fullPrompt, {
      width: 768, height: 432
    });
  } catch (e) {
    errors.push("FLUX.2 Klein 4B: " + String(e.message || e).slice(0, 100));
  }
  try {
    const photo=await commonsImage(prompt);
    return {imageData:photo.data,imageCredit:photo.credit,imageSource:photo.source,imageProvider:"Wikimedia Commons"};
  } catch(e) {
    errors.push("Wikimedia Commons: "+String(e.message||e).slice(0,120));
  }
  throw new Error(errors.join("; "));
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
               const generatedImage=await makeImage(env,section.visualPrompt);
               if(typeof generatedImage==="string"){
                 section.imageData=generatedImage;
                 section.imageProvider="Workers AI";
               } else {
                 section.imageData=generatedImage.imageData;
                 section.imageCredit=generatedImage.imageCredit;
                 section.imageSource=generatedImage.imageSource;
                 section.imageProvider=generatedImage.imageProvider;
               }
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
