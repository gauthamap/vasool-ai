import { upgradeWebSocket } from "@vercel/functions";
import { createClient } from "@supabase/supabase-js";
import WebSocket from "ws";

export const runtime = "nodejs";
export const maxDuration = 60;
const activeUsers = new Set();

export async function GET(req) {
  if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("WebSocket required",{status:426});
  const origin=req.headers.get("origin");
  if(origin && new URL(origin).host!==new URL(req.url).host) return new Response("Forbidden",{status:403});
  return upgradeWebSocket(client => {
    let upstream, userId, closed=false, authenticating=false, ready=false, bytes=0, frameCount=0, windowStart=Date.now();
    const send = obj => { if(!closed) try{client.send(JSON.stringify(obj))}catch{} };
    const finish = () => {
      if(closed)return;closed=true;clearTimeout(authTimer);clearTimeout(lifetime);
      if(userId)activeUsers.delete(userId);
      try{if(upstream?.readyState===WebSocket.OPEN)upstream.send(JSON.stringify({event:"end"}));upstream?.close()}catch{}
      try{client.close()}catch{}
    };
    const fail = message => {send({event:"fallback",message});finish()};
    const authTimer=setTimeout(()=>fail("Realtime authentication timed out"),10000);
    const lifetime=setTimeout(()=>fail("Realtime turn timed out"),45000);
    client.on("close",finish);
    client.on("error",finish);
    client.on("message",async raw=>{
      if(closed)return;
      try{
        const text=typeof raw==="string"?raw:Buffer.from(raw).toString("utf8");
        if(text.length>16000)return fail("Frame too large");
        const msg=JSON.parse(text);
        if(!authenticating){
          authenticating=true;
          if(msg.event!=="auth"||typeof msg.token!=="string"||msg.token.length>8192||! /^[0-9a-f-]{36}$/i.test(msg.customerId||""))return fail("Authentication required");
          const url=process.env.NEXT_PUBLIC_SUPABASE_URL,pub=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,key=process.env.SARVAM_API_KEY;
          if(!url||!pub||!key)return fail("Realtime configuration unavailable");
          const sb=createClient(url,pub,{global:{headers:{Authorization:"Bearer "+msg.token}},auth:{persistSession:false,autoRefreshToken:false}});
          const {data:{user},error}=await sb.auth.getUser(msg.token);
          if(closed)return;
          if(error||!user||activeUsers.has(user.id))return fail("Unable to start realtime session");
          userId=user.id;activeUsers.add(userId);
          const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
          const [c,i,a]=await Promise.all([
            sb.from("customers").select("call_consent,calling_suppressed").eq("id",msg.customerId).eq("owner_id",user.id).maybeSingle(),
            sb.from("invoices").select("id").eq("customer_id",msg.customerId).eq("owner_id",user.id).eq("collection_paused",false).gt("outstanding_amount",0).lt("due_date",date).limit(1),
            sb.from("collection_actions").select("action_type,due_date").eq("customer_id",msg.customerId).eq("owner_id",user.id).in("action_type",["commitment","reminder","escalation","opt_out"]).order("created_at",{ascending:false}).limit(1)
          ]);
          if(closed)return;
          const hold=a.data?.[0];
          if(c.error||i.error||a.error||!c.data?.call_consent||c.data.calling_suppressed||!i.data?.length||hold&&(["opt_out","escalation"].includes(hold.action_type)||hold.due_date>=date))return fail("Customer not eligible");
          const params=new URLSearchParams({model:"saaras:v4",language_code:"auto",stream_type:"fast",mode:"codemix",encoding:"linear16",sample_rate:"16000",endpointing:"vad",silence_duration_ms:"650",min_speech_duration_ms:"250"});
          upstream=new WebSocket("wss://api.sarvam.ai/speech-to-text-realtime/ws?"+params,{headers:{"api-subscription-key":key},handshakeTimeout:10000,maxPayload:65536});
          upstream.on("message",data=>{
            try{
              const m=JSON.parse(data.toString());
              if(m.event==="session.begin"){ready=true;clearTimeout(authTimer);send({event:"ready"})}
              else if(m.event==="transcript.partial")send({event:"partial",text:String(m.text||"").slice(0,1200)});
              else if(m.event==="transcript.final"){const text=String(m.text||"").trim().slice(0,1200);if(text){send({event:"final",text});finish()}}
              else if(m.event==="error"&&m.is_fatal)fail("Sarvam realtime unavailable");
            }catch{fail("Invalid realtime response")}
          });
          upstream.on("error",()=>fail("Sarvam realtime connection failed"));
          upstream.on("close",()=>{if(!closed)fail("Sarvam realtime connection closed")});
          return;
        }
        if(!ready||msg.event!=="audio_input"||typeof msg.audio!=="string"||! /^[A-Za-z0-9+/=]+$/.test(msg.audio))return;
        if(Date.now()-windowStart>=1000){windowStart=Date.now();frameCount=0}
        const audio=Buffer.from(msg.audio,"base64");
        if(++frameCount>30||audio.length>8000||audio.length%2!==0||(bytes+=audio.length)>960000)return fail("Realtime recording limit reached");
        if(upstream?.readyState===WebSocket.OPEN&&upstream.bufferedAmount<256000)upstream.send(audio);
      }catch{fail("Realtime session unavailable")}
    });
  });
}
