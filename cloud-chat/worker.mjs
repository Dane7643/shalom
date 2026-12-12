const SITE = "https://dane7643.github.io";
const SITE_MIRROR = "https://shalom.dane73566.workers.dev";
const CHAT_PAGE = SITE + "/shalom/?v=8c01a36#site-helper";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const policy = "אתה עוזר של אתר חדשות של המדינה. ענה בעברית ברורה. אל תמציא מידע עדכני או מקורות, ואל תיתן הוראות מזיקות. אל תבקש פרטי זיהוי.";

const WA_HOME = SITE + "/shalom/";
function whatsappReply(text) {
  const s=text.trim().slice(0,600), parts=[];
  if(/כותר|מבזק|עדכונ|חדשות|ynet/i.test(s))parts.push("כותרות אחרונות: "+WA_HOME+"#news");
  if(/שידור|וידאו|לייב|i24/i.test(s))parts.push("שידור חדשות חי: "+WA_HOME+"#live-video");
  if(/אוויר|אויר|תחזית|טמפרטורה|גשם/i.test(s))parts.push("מזג האוויר בחיפה: "+WA_HOME+"#weather");
  if(/טיול|מסלול|כרמל/i.test(s))parts.push("טיולים בכרמל: "+WA_HOME+"trips.html");
  return parts.length?parts.join("\n"):"שלום, אני הבוט של חדשות של המדינה. אפשר לבקש כותרות, שידור חי, מזג אוויר בחיפה או טיולים בכרמל.";
}
async function whatsappWebhook(request,env,url) {
  const reply=(text,status=200)=>new Response(text,{status,headers:{"Cache-Control":"no-store"}});
  const {WA_VERIFY_TOKEN,WA_APP_SECRET,WA_ACCESS_TOKEN,WA_PHONE_NUMBER_ID,WA_TEST_RECIPIENT,WA_GRAPH_VERSION}=env;
  if(!WA_VERIFY_TOKEN||!WA_APP_SECRET||!WA_ACCESS_TOKEN||!/^\d+$/.test(WA_PHONE_NUMBER_ID??"")||!/^\d{8,15}$/.test(WA_TEST_RECIPIENT??"")||!/^v\d+\.\d+$/.test(WA_GRAPH_VERSION??""))return reply("Not configured",503);
  if(request.method==="GET"){
    const p=url.searchParams;
    return p.get("hub.mode")==="subscribe"&&p.get("hub.verify_token")===WA_VERIFY_TOKEN&&p.has("hub.challenge")?reply(p.get("hub.challenge")):reply("Forbidden",403);
  }
  if(request.method!=="POST")return reply("Method not allowed",405);
  const sig=request.headers.get("x-hub-signature-256")?.match(/^sha256=([a-f0-9]{64})$/i)?.[1];
  if(!sig)return reply("Forbidden",403);
  let data;
  try{
    const reader=request.body.getReader(), chunks=[];let size=0;
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144){await reader.cancel();return reply("Too large",413);}chunks.push(value);}
    const body=new Uint8Array(size);let offset=0;
    for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.byteLength;}
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(WA_APP_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    if(!await crypto.subtle.verify("HMAC",key,Uint8Array.from(sig.match(/../g),pair=>parseInt(pair,16)),body))return reply("Forbidden",403);
    data=JSON.parse(new TextDecoder().decode(body));
  }catch{return reply("Invalid request",400);}
  if(data?.object!=="whatsapp_business_account")return reply("OK");
  for(const entry of data.entry??[])for(const change of entry.changes??[]){
    const value=change.value;
    if(change.field!=="messages"||value?.metadata?.phone_number_id!==WA_PHONE_NUMBER_ID)continue;
    for(const m of value.messages??[]){
      if(m.from!==WA_TEST_RECIPIENT||m.type!=="text"||typeof m.text?.body!=="string"||typeof m.id!=="string")continue;
      try{
        const out=await fetch("https://graph.facebook.com/"+WA_GRAPH_VERSION+"/"+WA_PHONE_NUMBER_ID+"/messages",{
          method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+WA_ACCESS_TOKEN},
          body:JSON.stringify({messaging_product:"whatsapp",to:m.from,type:"text",context:{message_id:m.id},text:{preview_url:false,body:whatsappReply(m.text.body)}}),
          signal:AbortSignal.timeout(6000)
        });
        if(!out.ok)return reply("Delivery failed",502);
      }catch{return reply("Delivery failed",502);}
    }
  }
  return reply("OK");
}


async function telegramWebhook(request, env) {
  const respond=(status,message)=>new Response(message,{status,headers:{"Cache-Control":"no-store"}});
  const token=env.TELEGRAM_BOT_TOKEN, secret=env.TELEGRAM_WEBHOOK_SECRET;
  if(!token||!secret||!env.LIMIT)return respond(503,"Not configured");
  if(request.method!=="POST")return respond(405,"Method not allowed");
  const signature=request.headers.get("x-telegram-bot-api-secret-token");
  if(!signature||signature!==secret)return respond(403,"Forbidden");
  let update;
  try {
    const reader=request.body.getReader(), decoder=new TextDecoder();
    let size=0, text="";
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>65536){await reader.cancel();return respond(413,"Too large");}
      text+=decoder.decode(value,{stream:true});
    }
    update=JSON.parse(text+decoder.decode());
  } catch {return respond(400,"Invalid update");}
  const m=update.message;
  if(m?.chat?.type!=="private"||!Number.isSafeInteger(m.chat.id)||m.from?.is_bot||typeof m.text!=="string")return respond(200,"OK");
  try {
    if(!(await env.LIMIT.limit({key:"tg:"+m.chat.id})).success)return respond(200,"OK");
    const result=await fetch("https://api.telegram.org/bot"+token+"/sendMessage",{
      method:"POST",headers:{"Content-Type":"application/json"},signal:AbortSignal.timeout(6000),
      body:JSON.stringify({chat_id:m.chat.id,text:whatsappReply(m.text),link_preview_options:{is_disabled:true}})
    });
    return result.ok?respond(200,"OK"):respond(502,"Delivery failed");
  }catch{return respond(502,"Delivery failed");}
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if(url.pathname==="/telegram")return telegramWebhook(request,env);
    if(url.pathname==="/whatsapp")return whatsappWebhook(request,env,url);
    const origin = request.headers.get("Origin");
    const allowed = origin === SITE || origin === SITE_MIRROR;
    if(url.pathname === "/" && (request.method === "GET" || request.method === "HEAD")) return new Response(null,{status:302,headers:{Location:CHAT_PAGE,"Cache-Control":"no-store"}});
    const headers = {"Cache-Control":"no-store","Vary":"Origin",...(allowed?{"Access-Control-Allow-Origin":origin}:{}),"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Content-Type"};
    const out = (obj,status=200)=>Response.json(obj,{status,headers});
    if(url.pathname==="/health"&&request.method==="GET")return out({ready:!!env.AI&&!!env.LIMIT});
    if(url.pathname!=="/chat")return out({error:"not_found"},404);
    if(!allowed)return out({error:"origin_denied"},403);
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
    if(request.method!=="POST")return out({error:"method_not_allowed"},405);
    if(!env.AI||!env.LIMIT)return out({error:"not_configured"},503);
    if(!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json"))return out({error:"content_type"},415);
    let input;
    try{
      const reader=request.body?.getReader();
      if(!reader)return out({error:"invalid_body"},400);
      const decoder=new TextDecoder();let text="",size=0;
      for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>6000){await reader.cancel();return out({error:"too_large"},413);}text+=decoder.decode(part.value,{stream:true});}
      input=JSON.parse(text+decoder.decode());
    }catch{return out({error:"invalid_body"},400);}
    const question=typeof input?.question==="string"?input.question.trim():"";
    if(!question||question.length>600)return out({error:"invalid_question"},400);
    const key=request.headers.get("CF-Connecting-IP")||"unknown";
    try {
      if(!(await env.LIMIT.limit({key})).success)return out({error:"slow_down"},429);
      const result=await env.AI.run(MODEL,{messages:[{role:"system",content:policy},{role:"user",content:question}],max_tokens:300,chat_template_kwargs:{enable_thinking:false}});
      const answer=typeof result?.response==="string"?result.response.trim():result?.choices?.[0]?.message?.content?.trim();
      return answer?out({answer}):out({error:"no_answer"},502);
    }catch{return out({error:"ai_unavailable"},503);}
  }
};
