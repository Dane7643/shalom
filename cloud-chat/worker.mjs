const SITE = "https://dane7643.github.io";
const SITE_MIRROR = "https://shalom.dane73566.workers.dev";
const CHAT_PAGE = SITE + "/shalom/?v=8c01a36#site-helper";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const policy = "אתה עוזר של אתר חדשות של המדינה. ענה בעברית ברורה. אל תמציא מידע עדכני או מקורות, ואל תיתן הוראות מזיקות. אל תבקש פרטי זיהוי.";
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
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
