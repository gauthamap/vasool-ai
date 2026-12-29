"use client";
import { useEffect, useState, useRef } from "react";
import { AuthGate, SignOutButton } from "./auth-gate";
import { getSupabase } from "../lib/supabase";

const money = n => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",maximumFractionDigits:2}).format(n);
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const age = (due,now) => Math.round((Date.parse(now)-Date.parse(due))/86400000);
const fields = ["customer_code","business_name","contact_name","email","phone","preferred_language","invoice_number","due_date","invoice_amount","outstanding_amount"];
const blank = Object.fromEntries(fields.map(k=>[k,""]));
const inputStyle = {width:"100%",padding:"10px",border:"1px solid #dce4e0",borderRadius:8,background:"white",color:"#243b35"};
const gridStyle = {display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:14};
const labels = {customer_code:"Customer code",business_name:"Business name",contact_name:"Contact name",email:"Email",phone:"Phone",preferred_language:"Language (en / ta / hi)",invoice_number:"Invoice number",due_date:"Due date",invoice_amount:"Invoice amount (₹)",outstanding_amount:"Outstanding (₹)"};

function parseCSV(text) {
  const rows=[]; let row=[],field="",quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}
    else if(c===","&&!quoted){row.push(field.trim());field="";}
    else if((c==="\n"||c==="\r")&&!quoted){if(c==="\r"&&text[i+1]==="\n")i++;row.push(field.trim());if(row.some(Boolean))rows.push(row);row=[];field="";}
    else field+=c;
  }
  if(quoted)throw Error("Unclosed CSV quote");
  row.push(field.trim());if(row.some(Boolean))rows.push(row);
  const headers=rows.shift()?.map(x=>x.replace(/^\uFEFF/,""));
  if(!headers || fields.some(x=>!headers.includes(x)))throw Error("Use the supplied CSV column headers.");
  if(rows.length>200)throw Error("Import up to 200 invoices at a time.");
  return rows.map((r,i)=>{if(r.length!==headers.length)throw Error("Incorrect number of columns at row "+(i+2));return Object.fromEntries(headers.map((k,j)=>[k,r[j]]))});
}
function validate(r){
  for(const key of ["customer_code","business_name","invoice_number","due_date","invoice_amount","outstanding_amount"]) if(!String(r[key]??"").trim()) throw Error(labels[key]+" is required.");
  const validDate=/^\d{4}-\d{2}-\d{2}$/.test(r.due_date) && !isNaN(Date.parse(r.due_date)) && new Date(r.due_date).toISOString().slice(0,10)===r.due_date;
  if(!validDate)throw Error("Due date must be YYYY-MM-DD.");
  const a=Number(r.invoice_amount),b=Number(r.outstanding_amount);
  if(!Number.isFinite(a)||!Number.isFinite(b)||a<=0||b<0||b>a||a>=1e12||!/^\d+(\.\d{1,2})?$/.test(String(r.invoice_amount))||!/^\d+(\.\d{1,2})?$/.test(String(r.outstanding_amount)))throw Error("Amounts must be valid positive invoice values and outstanding cannot exceed invoice.");
  if(r.preferred_language&&!["en","ta","hi","unknown"].includes(r.preferred_language))throw Error("Language must be en, ta, hi or unknown.");
}

const voiceLanguages={en:"English",ta:"Tamil",hi:"Hindi",hinglish:"Hinglish (Hindi + English)",tanglish:"Tanglish (Tamil + English)"};
const greeting = {en:"Hello, I am Vasool AI, a virtual collection assistant. Am I speaking with the authorized accounts contact?",ta:"வணக்கம்! நான் வசூல் AI, உங்கள் மெய்நிகர் வசூல் உதவியாளர். கணக்குகளைக் கவனிக்கும் அங்கீகரிக்கப்பட்ட நபரிடம் பேசுகிறேனா?",hi:"नमस्ते! मैं वसूल एआई, आपका वर्चुअल भुगतान सहायक हूँ। क्या मैं अधिकृत लेखा संपर्क से बात कर रहा हूँ?",hinglish:"नमस्ते! मैं Vasool AI हूँ, आपका virtual collection assistant. क्या आप accounts handle करने वाले authorized contact हैं?",tanglish:"வணக்கம்! நான் Vasool AI, உங்கள் virtual collection assistant. Accounts handle பண்ணும் authorized contact நீங்கதானா?"};
const actionNames={commitment:"Payment commitment",reminder:"Callback reminder",escalation:"Human review",payment_link:"Demo payment link",opt_out:"Do not contact",no_answer:"No answer"};
const futureDate = (days) => new Date(Date.parse(today())+days*86400000).toISOString().slice(0,10);
// Normalize browser recordings to mono PCM WAV at 16 kHz for speech recognition.
async function speechWav(blob){
  const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  if(!Offline)throw Error("Audio conversion is unavailable in this browser. Try Chrome or use the typed response.");
  const decoder=new Offline(1,1,16000);
  const decoded=await decoder.decodeAudioData(await blob.arrayBuffer());
  if(decoded.duration<0.25)throw Error("Recording is too short. Speak for at least one second and try again.");
  const channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
  const count=decoded.length,rate=decoded.sampleRate;
  const bytes=new ArrayBuffer(44+count*2),view=new DataView(bytes);
  const tag=(offset,value)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i))};
  tag(0,"RIFF");view.setUint32(4,36+count*2,true);tag(8,"WAVE");tag(12,"fmt ");
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  tag(36,"data");view.setUint32(40,count*2,true);
  let peak=0;
  for(let i=0;i<count;i++){let sample=0;for(const channel of channels)sample+=channel[i]/channels.length;sample=Math.max(-1,Math.min(1,sample));peak=Math.max(peak,Math.abs(sample));view.setInt16(44+i*2,sample<0?sample*32768:sample*32767,true)}
  if(peak<0.001)throw Error("No audible voice was detected. Check your microphone input and try again.");
  return new Blob([bytes],{type:"audio/wav"});
}
function VoiceSession({customer,onSave,onClose,canSave,busy}){
  const [phase,setPhase]=useState("idle"),[mode,setVoiceMode]=useState("live"),[auto,setAuto]=useState(true),[language,setLanguage]=useState(["en","ta","hi"].includes(customer.preferred_language)?customer.preferred_language:"en");
  const [messages,setMessages]=useState([]),[draft,setDraft]=useState(""),[proposal,setProposal]=useState(null),[error,setError]=useState(""),[audio,setAudio]=useState(""),[localUrl,setLocalUrl]=useState(""),[clock,setClock]=useState(0),[level,setLevel]=useState(0),[recorded,setRecorded]=useState(false);
  const active=useRef(true),phaseRef=useRef("idle"),streamRef=useRef(null),recRef=useRef(null),timerRef=useRef(null),meterRef=useRef(null),ctxRef=useRef(null),abortRef=useRef(null),audioRef=useRef(null),urlRef=useRef(""),autoRef=useRef(false),modeRef=useRef("live"),historyRef=useRef([]),proposalRef=useRef(null),sessionRef=useRef(0),startRef=useRef(null),audioSerial=useRef(0),saving=useRef(false),endRef=useRef(null),langRef=useRef(language);
  const [realtime,setRealtime]=useState(false),[partial,setPartial]=useState("");
  const rtRef=useRef(false),socketRef=useRef(null),speakerCtx=useRef(null),playbackRef=useRef(null);
  function phaseTo(p){phaseRef.current=p;setPhase(p)}
  function updateHistory(v){historyRef.current=v;setMessages(v)}
  function updateProposal(v){proposalRef.current=v;setProposal(v)}
  function cleanupMic(){
    clearTimeout(timerRef.current);clearInterval(meterRef.current);timerRef.current=null;meterRef.current=null;
    streamRef.current?.getTracks().forEach(t=>t.stop());streamRef.current=null;
    if(ctxRef.current){ctxRef.current.close().catch(()=>{});ctxRef.current=null}
  }
  function halt(){
    sessionRef.current++;autoRef.current=false;abortRef.current?.abort();abortRef.current=null;
    if(recRef.current&&recRef.current.state!=="inactive"){recRef.current.onstop=null;recRef.current.stop()}
    recRef.current=null;closeRealtime();playbackRef.current?.();playbackRef.current=null;if(speakerCtx.current){speakerCtx.current.close().catch(()=>{});speakerCtx.current=null}rtRef.current=false;audioRef.current?.pause();if(typeof window!=="undefined")window.speechSynthesis?.cancel();
  }
  useEffect(()=>{active.current=true;return()=>{active.current=false;halt();if(urlRef.current)URL.revokeObjectURL(urlRef.current)}},[]);
  useEffect(()=>{if(phase==="idle"||phase==="ended")return;const t=setInterval(()=>setClock(n=>n+1),1000);return()=>clearInterval(t)},[phase]);
  function afterSpeech(serial){
    if(!active.current||serial!==audioSerial.current||phaseRef.current!=="speaking")return;
    if(proposalRef.current){phaseTo("review");return}
    phaseTo("ready");if(autoRef.current&&modeRef.current==="live")startRef.current?.();
  }
  function localSpeak(text,lang){
    if(!window.speechSynthesis||!window.SpeechSynthesisUtterance){phaseTo("ready");return}
    const serial=++audioSerial.current;
    phaseTo("speaking");const utterance=new SpeechSynthesisUtterance(text);
    utterance.lang=(lang==="hinglish"?"hi":lang==="tanglish"?"ta":lang)+"-IN";utterance.rate=0.94;
    utterance.onend=()=>afterSpeech(serial);
    utterance.onerror=()=>{if(active.current&&phaseRef.current==="speaking"&&serial===audioSerial.current){phaseTo("ready");setError("Opening greeting audio unavailable. You can read the greeting and continue.")}};
    window.speechSynthesis.cancel();window.speechSynthesis.speak(utterance);
  }
  async function begin(){
    halt();autoRef.current=auto&&mode==="live";modeRef.current=mode;langRef.current=language;rtRef.current=realtime&&autoRef.current;
    if(rtRef.current){try{const AC=window.AudioContext||window.webkitAudioContext;speakerCtx.current=new AC();await speakerCtx.current.resume()}catch{rtRef.current=false;setRealtime(false)}}
    setClock(0);setError("");setAudio("");setDraft("");updateProposal(null);setRecorded(false);
    if(urlRef.current){URL.revokeObjectURL(urlRef.current);urlRef.current="";setLocalUrl("")}
    if(mode==="rehearsal"){updateHistory([{role:"assistant",content:greeting[language]}]);localSpeak(greeting[language].replace(/!/g,"."),language);return}
    updateHistory([]);phaseTo("connecting");const session=sessionRef.current;
    const controller=new AbortController();abortRef.current=controller;
    try{
      const {data}=await getSupabase().auth.getSession();
      if(!active.current||session!==sessionRef.current)return;
      const fd=new FormData();fd.set("customerId",customer.id);fd.set("operation","greeting");fd.set("language",language);
      const res=await fetch("/api/agent",{method:"POST",headers:{Authorization:"Bearer "+(data.session?.access_token||"")},body:fd,signal:controller.signal});
      const body=await res.json();if(!res.ok)throw Error(body.error||"Greeting unavailable");
      if(!active.current||session!==sessionRef.current)return;
      updateHistory([{role:"assistant",content:body.reply}]);
      if(!body.audio)throw Error("Greeting audio unavailable. Read the greeting and continue manually.");
      ++audioSerial.current;setAudio(body.audio);phaseTo("speaking");
    }catch(e){if(active.current&&session===sessionRef.current){updateHistory([{role:"assistant",content:greeting[language].replace(/!/g,".")}]);autoRef.current=false;setAuto(false);phaseTo("ready");setError(e.message||"Greeting unavailable. Continue manually.")}}
    finally{if(session===sessionRef.current)abortRef.current=null}
  }

  function closeRealtime(){
    const s=socketRef.current;socketRef.current=null;
    if(s){s.onmessage=null;s.onclose=null;s.onerror=null;try{s.close()}catch{}}
    cleanupMic();if(active.current){setPartial("");setLevel(0)}
  }
  async function startRealtime(){
    if(phaseRef.current!=="ready")return;
    const session=sessionRef.current;phaseTo("recording");setError("");setAudio("");setPartial("");
    let socket;
    const valid=()=>active.current&&session===sessionRef.current&&socketRef.current===socket;
    const fallback=()=>{
      if(!valid())return;
      closeRealtime();rtRef.current=false;setRealtime(false);phaseTo("ready");
      setError("Realtime microphone unavailable. Select Speak now to retry with standard hands-free mode.");
    };
    try{
      const {data}=await getSupabase().auth.getSession();
      if(!active.current||session!==sessionRef.current||phaseRef.current!=="recording")return;
      socket=new WebSocket(location.origin.replace(/^http/,"ws")+"/api/realtime");socketRef.current=socket;
      socket.onopen=()=>socket.send(JSON.stringify({event:"auth",token:data.session?.access_token,customerId:customer.id}));
      socket.onerror=fallback;socket.onclose=fallback;
      timerRef.current=setTimeout(fallback,42000);
      socket.onmessage=async e=>{
        if(!valid())return;
        let msg;try{msg=JSON.parse(e.data)}catch{return}
        if(msg.event==="fallback"||msg.event==="error"){fallback();return}
        if(msg.event==="partial"){setPartial(msg.text||"");return}
        if(msg.event==="final"){
          const transcript=String(msg.text||"").trim();
          if(!transcript){fallback();return}
          closeRealtime();submit(transcript);return
        }
        if(msg.event!=="ready")return;
        try{
          const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
          if(!valid()){stream.getTracks().forEach(t=>t.stop());return}
          streamRef.current=stream;
          const AC=window.AudioContext||window.webkitAudioContext;
          const ctx=new AC();ctxRef.current=ctx;await ctx.resume();if(!valid())return;
          const source=ctx.createMediaStreamSource(stream),processor=ctx.createScriptProcessor(2048,1,1);
          const mute=ctx.createGain();mute.gain.value=0;
          let frames=[],carry=0;const ratio=ctx.sampleRate/16000;
          processor.onaudioprocess=ev=>{
            if(!valid()||socket.readyState!==WebSocket.OPEN)return;
            const channel=ev.inputBuffer.getChannelData(0);let sum=0;
            for(const sample of channel)sum+=sample*sample;
            setLevel(Math.min(100,Math.round(Math.sqrt(sum/channel.length)*420)));
            let i=carry;
            for(;i<channel.length;i+=ratio){const x=Math.max(-1,Math.min(1,channel[Math.floor(i)]));frames.push(x<0?x*32768:x*32767)}
            carry=i-channel.length;
            while(frames.length>=1600){
              const pcm=new Int16Array(frames.splice(0,1600));
              if(socket.bufferedAmount>64000){fallback();return}
              socket.send(JSON.stringify({event:"audio_input",audio:btoa(String.fromCharCode(...new Uint8Array(pcm.buffer)))}));
            }
          };
          source.connect(processor);processor.connect(mute);mute.connect(ctx.destination);
        }catch{fallback()}
      };
    }catch{
      if(active.current&&session===sessionRef.current){closeRealtime();rtRef.current=false;setRealtime(false);phaseTo("ready");setError("Realtime connection unavailable. Try standard hands-free mode.")}
    }
  }
  async function playStream(res,session,text){
    if(!res.body)throw Error("Streaming response unavailable.");
    const reader=res.body.getReader(),decoder=new TextDecoder(),serial=++audioSerial.current;
    const ctx=speakerCtx.current;
    let pending="",nextTime=0,received=false,cancelled=false,voiceError=false,restAudio="",odd=null,timer=null;
    const sources=new Set();
    const valid=()=>!cancelled&&active.current&&session===sessionRef.current;
    const stop=()=>{cancelled=true;clearTimeout(timer);reader.cancel().catch(()=>{});for(const source of sources){try{source.stop()}catch{}}sources.clear()};
    playbackRef.current=stop;
    try{
      while(valid()){
        const {done,value}=await reader.read();if(done)break;
        pending+=decoder.decode(value,{stream:true});
        const lines=pending.split("\n");pending=lines.pop();
        for(const line of lines){
          if(!valid()||!line.trim())continue;
          const body=JSON.parse(line);
          if(body.event==="reply"){
            received=true;
            if(Object.hasOwn(voiceLanguages,body.language))langRef.current=body.language;
            updateHistory([...historyRef.current,{role:"user",content:body.transcript||text},{role:"assistant",content:body.reply}]);setDraft("");updateProposal(body.action||null);
          }else if(body.event==="pcm"){
            if(!ctx){voiceError=true;continue}
            const raw=atob(body.data),bytes=new Uint8Array(raw.length+(odd===null?0:1));
            let off=0;if(odd!==null){bytes[0]=odd;off=1}
            for(let i=0;i<raw.length;i++)bytes[i+off]=raw.charCodeAt(i);
            odd=bytes.length%2?bytes[bytes.length-1]:null;
            const n=Math.floor(bytes.length/2);if(!n)continue;
            const audioBuffer=ctx.createBuffer(1,n,16000),samples=audioBuffer.getChannelData(0),view=new DataView(bytes.buffer);
            for(let i=0;i<n;i++)samples[i]=view.getInt16(i*2,true)/32768;
            const source=ctx.createBufferSource();source.buffer=audioBuffer;source.connect(ctx.destination);sources.add(source);source.onended=()=>sources.delete(source);
            const at=Math.max(ctx.currentTime+0.05,nextTime);source.start(at);nextTime=at+audioBuffer.duration;
            if(phaseRef.current!=="speaking")phaseTo("speaking");
          }else if(body.event==="audio"){restAudio=body.audio||""}
          else if(body.event==="voice_error"){voiceError=true}
        }
      }
    }catch(e){if(!valid())return;if(!received)throw e;voiceError=true}
    if(!valid())return;
    if(!received)throw Error("Empty streaming response.");
    if(restAudio){playbackRef.current=null;setAudio(restAudio);phaseTo("speaking");return}
    if(nextTime&&ctx){
      timer=setTimeout(()=>{if(!valid())return;playbackRef.current=null;if(voiceError){autoRef.current=false;setAuto(false);setError("Voice stream interrupted. Continue manually or use standard mode.")}afterSpeech(serial)},Math.max(0,(nextTime-ctx.currentTime)*1000)+80);
    }else{
      playbackRef.current=null;autoRef.current=false;setAuto(false);phaseTo(proposalRef.current?"review":"ready");setError("Text response received; streaming audio is unavailable. Restart in standard mode.");
    }
  }

  async function submit(text="",blob=null){
    if(phaseRef.current!=="ready"&&phaseRef.current!=="recording")return;
    if(!blob&&!text.trim())return;
    if(modeRef.current==="rehearsal")return;
    const session=sessionRef.current;phaseTo("processing");setError("");setAudio("");updateProposal(null);
    try{
      const {data}=await getSupabase().auth.getSession();
      if(!active.current||session!==sessionRef.current)return;
      const fd=new FormData();fd.set("customerId",customer.id);fd.set("text",text);fd.set("history",JSON.stringify(historyRef.current.slice(-8)));fd.set("language",langRef.current);if(rtRef.current)fd.set("stream","1");
      if(blob){let wav;try{wav=await speechWav(blob)}catch(e){throw Error(e.message||"Audio conversion failed. Try recording again or use the typed reply.")}if(!active.current||session!==sessionRef.current)return;fd.set("audio",wav,"speech.wav")}
      const controller=new AbortController();abortRef.current=controller;
      const res=await fetch("/api/agent",{method:"POST",headers:{Authorization:"Bearer "+(data.session?.access_token||"")},body:fd,signal:controller.signal});
      if(res.ok&&res.headers.get("content-type")?.includes("application/x-ndjson")){await playStream(res,session,text);return}
      const body=await res.json();if(!res.ok)throw Error(body.error||"Agent unavailable");
      if(!active.current||session!==sessionRef.current)return;
      if(Object.hasOwn(voiceLanguages,body.language))langRef.current=body.language;
      updateHistory([...historyRef.current,{role:"user",content:body.transcript||text},{role:"assistant",content:body.reply}]);setDraft("");updateProposal(body.action||null);
      if(body.audio){++audioSerial.current;setAudio(body.audio);phaseTo("speaking")}
      else {phaseTo(body.action?"review":"ready");setError("Text response received, but Sarvam speech playback is unavailable. Check voice configuration.");}
    }catch(e){if(active.current&&session===sessionRef.current){setError(e.name==="AbortError"?"Conversation paused.":e.message||"Voice agent unavailable.");phaseTo("ready");autoRef.current=false;setAuto(false)}}
    finally{if(session===sessionRef.current)abortRef.current=null}
  }
  useEffect(()=>{if(phase==="speaking"&&audio&&audioRef.current){const serial=audioSerial.current;audioRef.current.play().catch(()=>{if(active.current&&serial===audioSerial.current){setError("Select Play response to hear the agent.");}})}},[audio,phase]);
  async function startRecording(){
    if(phaseRef.current!=="ready")return;
    const session=sessionRef.current;setError("");setAudio("");phaseTo("recording");setLevel(0);
    try{
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error("Microphone recording is not supported in this browser.");
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      if(!active.current||session!==sessionRef.current||phaseRef.current!=="recording"){stream.getTracks().forEach(t=>t.stop());return}
      streamRef.current=stream;const mime=["audio/webm;codecs=opus","audio/webm","audio/mp4","audio/ogg;codecs=opus"].find(t=>MediaRecorder.isTypeSupported(t));
      const rec=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);recRef.current=rec;const chunks=[];let voiceDetected=false,discard=false;
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
      rec.onerror=()=>{cleanupMic();if(active.current&&session===sessionRef.current){setError("Recording failed. Try again or type your reply.");phaseTo("ready")}};
      rec.onstop=()=>{cleanupMic();recRef.current=null;if(!active.current||session!==sessionRef.current)return;setLevel(0);if(discard){phaseTo("ready");setError("No speech detected. Select Speak now to retry, or type your reply.");return}const blob=new Blob(chunks,{type:rec.mimeType||mime||"audio/webm"});if(!blob.size){setError("No sound recorded; try again.");phaseTo("ready");return}if(modeRef.current==="rehearsal"){if(urlRef.current)URL.revokeObjectURL(urlRef.current);urlRef.current=URL.createObjectURL(blob);setLocalUrl(urlRef.current);phaseTo("ready");return}submit("",blob)};
      rec.start();timerRef.current=setTimeout(()=>{if(rec.state==="recording"){discard=autoRef.current&&!voiceDetected;rec.stop()}},20000);
      try{
        const AC=window.AudioContext||window.webkitAudioContext;
        if(AC){const ctx=new AC();ctxRef.current=ctx;await ctx.resume();if(!active.current||session!==sessionRef.current||rec.state!=="recording")return;const source=ctx.createMediaStreamSource(stream),analyser=ctx.createAnalyser();analyser.fftSize=1024;source.connect(analyser);const samples=new Uint8Array(analyser.fftSize);let lastVoice=Date.now(),started=Date.now(),voiceFrames=0;
          meterRef.current=setInterval(()=>{if(rec.state!=="recording")return;analyser.getByteTimeDomainData(samples);let sum=0;for(const v of samples)sum+=((v-128)/128)**2;const rms=Math.sqrt(sum/samples.length);setLevel(Math.min(100,Math.round(rms*420)));if(rms>0.018){lastVoice=Date.now();voiceFrames++;if(voiceFrames>=2)voiceDetected=true}if(autoRef.current&&voiceDetected&&Date.now()-lastVoice>950&&Date.now()-started>650)rec.stop()},100)}
      }catch{}
    }catch(e){cleanupMic();recRef.current=null;if(active.current&&session===sessionRef.current){phaseTo("ready");autoRef.current=false;setAuto(false);setError("Microphone unavailable or permission denied. Use the typed reply or grant mic access and try again.")}}
  }
  startRef.current=()=>rtRef.current?startRealtime():startRecording();
  function stopMic(){if(rtRef.current){sessionRef.current++;closeRealtime();rtRef.current=false;setRealtime(false);phaseTo("ready");setError("Realtime microphone stopped. Speak again in standard mode.");return}if(recRef.current?.state==="recording")recRef.current.stop();else{sessionRef.current++;cleanupMic();phaseTo("ready")}}
  function pauseForText(){halt();setAuto(false);setLevel(0);phaseTo("ready");setError("")}
  function end(){halt();phaseTo("ended");setLevel(0)}
  endRef.current=end;
  function rehearsal(kind){
    if(modeRef.current!=="rehearsal"||phaseRef.current!=="ready")return;
    const due=futureDate(7);
    const table={
      commitment:["Yes, I handle accounts. I will pay in seven days.","Thank you for confirming. I'll record your promised payment date.",{type:"commitment",date:due,summary:"Customer promised to pay within seven days."}],
      reminder:["Yes, but please call me in two days.","Of course. I'll record your preferred callback date.",{type:"reminder",date:futureDate(2),summary:"Requested a follow-up in two days."}],
      escalation:["I am the accounts contact, but I dispute the invoice.","I understand. I'll refer this to the accounts team for a review.",{type:"escalation",date:null,summary:"Customer disputes the invoice."}],
      payment_link:["Yes, I handle accounts. Can you share a payment link?","I can suggest a simulated payment link for your review.",{type:"payment_link",date:null,summary:"Requested a demo payment link."}],
      opt_out:["Please stop calling.","Understood. I'll record your request not to be contacted.",{type:"opt_out",date:null,summary:"Requested no further calls."}]
    };
    const item=table[kind];if(!item)return;updateHistory([...historyRef.current,{role:"user",content:item[0]},{role:"assistant",content:item[1]}]);updateProposal(item[2]);phaseTo("review");
  }
  async function confirm(){
    if(!proposalRef.current||saving.current)return;saving.current=true;setError("");
    try{const result=await onSave(proposalRef.current,historyRef.current,modeRef.current==="rehearsal");if(result){setRecorded(true);updateProposal(null);end()}else setError("Could not record the outcome. Check the workspace message and retry.");}
    finally{saving.current=false}
  }
  const locked=phase!=="idle"&&phase!=="ended",mins=String(Math.floor(clock/60)).padStart(2,"0"),secs=String(clock%60).padStart(2,"0");
  const labels={idle:"Ready to start",connecting:"Connecting to Sarvam",ready:"Your turn",recording:"Listening",processing:"Transcribing and thinking",speaking:"Agent speaking",review:"Review proposed outcome",ended:"Conversation ended"};
  return <section className="panel" id="voice-session" style={{border:"1px solid #d6e5df",padding:0,overflow:"hidden"}}>
    <header style={{background:"#173c35",color:"#fff",padding:"20px 24px",display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}><span style={{background:"#367d68",width:44,height:44,borderRadius:14,display:"grid",placeItems:"center",fontWeight:800,fontSize:22}}>V</span><div style={{flex:1}}><h2 style={{fontSize:20,margin:0,color:"white"}}>AI collection conversation</h2><p style={{color:"#cce4da",margin:"5px 0 0",fontSize:13}}>{customer.business_name} · {customer.eligible.length} eligible invoices · {money(customer.balance)}</p></div><div style={{fontSize:13,padding:"8px 11px",background:"#28584a",borderRadius:8}}>{labels[phase]}{locked?" · "+mins+":"+secs:""}</div><button onClick={()=>{halt();onClose()}} disabled={busy} style={{color:"#fff",background:"transparent",border:"1px solid #719a8e",padding:"8px 12px",borderRadius:8}}>Close</button></header>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))",gap:20,padding:22}}>
      <div style={{display:"flex",flexDirection:"column",gap:12,minWidth:0}}>
        <h3 style={{fontSize:15,margin:0}}>Conversation setup</h3>
        <label>Mode<select style={inputStyle} value={mode} disabled={locked} onChange={e=>{setVoiceMode(e.target.value);setAuto(e.target.value==="live")}}><option value="live">Live Sarvam AI</option><option value="rehearsal">Scripted rehearsal — no API</option></select></label>
        <label>Opening language<select style={inputStyle} value={language} disabled={locked} onChange={e=>setLanguage(e.target.value)}>{Object.entries(voiceLanguages).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label style={{display:"flex",gap:8,alignItems:"start",fontSize:13}}><input type="checkbox" checked={auto} disabled={locked||mode==="rehearsal"} onChange={e=>setAuto(e.target.checked)}/>Hands-free conversation (automatically listen and respond)</label>
        <label style={{display:"flex",gap:8,alignItems:"start",fontSize:13}}><input type="checkbox" checked={realtime} disabled={locked||mode==="rehearsal"||!auto} onChange={e=>setRealtime(e.target.checked)}/>Realtime streaming (experimental)</label>
        <div style={{padding:16,borderRadius:12,background:"#f1f6f3",display:"flex",flexDirection:"column",gap:10}}>
          <div style={{fontSize:13,color:"#547269"}}>{mode==="live"?"Live Sarvam voice throughout. Hands-free mode listens automatically after playback and submits when you pause. English, Tamil, Hindi, Hinglish and Tanglish.":"English scripted sample outcomes and a local microphone sound check. Not a Sarvam response."}</div>
          {locked&&<div style={{textAlign:"center",padding:"14px 4px 7px"}}>
            <div aria-hidden="true" style={{width:82,height:82,margin:"0 auto 12px",borderRadius:"50%",display:"grid",placeItems:"center",background:phase==="recording"?"#d4f0e3":"#e1ede7",boxShadow:phase==="recording"?"0 0 0 7px #e4f4ed":"0 0 0 6px #eaf2ee"}}>
              <div style={{width:62,height:62,borderRadius:"50%",background:phase==="review"?"#d49b45":"#14594c",display:"grid",placeItems:"center",color:"white",fontSize:24,fontWeight:700}}>{phase==="recording"?<span aria-hidden="true">●</span>:phase==="processing"||phase==="connecting"?"…":phase==="review"?"✓":"V"}</div>
            </div>
            <strong role="status" style={{fontSize:17,color:"#173c35"}}>{labels[phase]}</strong>
            <p style={{fontSize:12,color:"#547269",margin:"7px 0 0"}}>{phase==="recording"?"Speak naturally, then pause.":phase==="speaking"?"Listen to the agent.":phase==="processing"?"Preparing the next response.":phase==="connecting"?"Generating your opening greeting.":phase==="review"?"Review and confirm the suggested action.":"Use your microphone or type a response."}</p>
          </div>}
          {(phase==="idle"||phase==="ended")&&<button className="primary-button" onClick={begin}>{phase==="ended"?"Start new conversation":"Start conversation"}</button>}
          {phase==="ready"&&<button className="primary-button" onClick={()=>startRef.current?.()}>{mode==="rehearsal"?"Test microphone":"Speak now"}</button>}
          {phase==="recording"&&<><div role="meter" aria-label="Microphone sound level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={level} style={{height:8,background:"#dce7e1",borderRadius:9}}><div style={{height:8,width:level+"%",borderRadius:9,background:"#369b7d",transition:"width .1s"}}/></div><button className="primary-button" onClick={stopMic} style={{background:"#b42318"}}>{rtRef.current?"Switch to standard microphone":mode==="rehearsal"?"Stop recording":auto?"Stop & send now":"Stop recording & send"}</button><small>{rtRef.current?"Live transcription — pause naturally to send.":auto?"Automatically sends after a short pause. Up to 20 seconds per reply.":"Stop when finished. Up to 20 seconds per reply."}</small>{mode==="live"&&<button onClick={pauseForText} style={{background:"white",border:"1px solid #c7d8d0",padding:8,borderRadius:8}}>Pause microphone / type instead</button>}</>}
          {phase==="processing"&&<p role="status">Processing your reply…</p>}
          {phase==="speaking"&&<button onClick={()=>{playbackRef.current?.();playbackRef.current=null;audioRef.current?.pause();window.speechSynthesis?.cancel();afterSpeech(audioSerial.current)}}>Skip playback</button>}
          {locked&&<button disabled={busy} onClick={end} style={{border:"1px solid #d8b4b0",background:"white",padding:10,color:"#b42318",borderRadius:8}}>End conversation</button>}
        </div>
        {localUrl&&<div><strong>Local microphone recording</strong><audio controls src={localUrl} style={{width:"100%"}}/><small>Audio stays in this browser; it was not transcribed or uploaded.</small></div>}
        <p style={{fontSize:12,color:"#6b827a",margin:0}}>Test data only. Never enter private account information, OTPs or real customer details.</p>
      </div>
      <div style={{minWidth:0,display:"flex",flexDirection:"column",gap:12}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}><h3 style={{fontSize:15,margin:0}}>Conversation transcript</h3><span style={{fontSize:12,background:mode==="rehearsal"?"#fff1d9":"#e6f4ee",padding:"5px 8px",borderRadius:8,color:"#315d4b"}}>{mode==="rehearsal"?"Scripted rehearsal":"Sarvam mode"}</span></div>
        <div aria-live="polite" style={{minHeight:180,maxHeight:340,overflowY:"auto",background:"#f7f9f8",border:"1px solid #e4eae7",borderRadius:12,padding:12,display:"flex",flexDirection:"column",gap:10}}>
          {partial&&<div style={{color:"#547269",fontSize:13,fontStyle:"italic"}}>Listening: {partial}</div>}
          {!messages.length&&<p style={{color:"#71837b",margin:8}}>Start a conversation to hear the opening greeting.</p>}
          {messages.map((m,i)=><div key={i} style={{alignSelf:m.role==="user"?"flex-end":"flex-start",background:m.role==="user"?"#14594c":"#fff",color:m.role==="user"?"white":"#203d34",padding:"10px 13px",borderRadius:12,maxWidth:"95%",border:m.role==="assistant"?"1px solid #dfebe4":"none"}}><strong style={{fontSize:11,opacity:.8}}>{m.role==="assistant"?"Vasool AI":"Customer"}</strong><p style={{margin:"4px 0 0",lineHeight:1.55,whiteSpace:"pre-wrap"}}>{m.content}</p></div>)}
        </div>
        {audio&&<audio ref={audioRef} controls src={"data:audio/wav;base64,"+audio} onEnded={()=>afterSpeech(audioSerial.current)} style={{width:"100%"}}/>}
        {mode==="live"&&phase==="ready"&&<form onSubmit={e=>{e.preventDefault();submit(draft)}}><label style={{fontSize:13}}>Or type your response<textarea rows={2} style={inputStyle} value={draft} maxLength={1200} onChange={e=>setDraft(e.target.value)} placeholder="Respond as the customer"/></label><button className="primary-button" disabled={!draft.trim()}>Send text response</button></form>}
        {mode==="rehearsal"&&phase==="ready"&&<div><p style={{fontSize:13,margin:"0 0 8px"}}>Choose a scripted customer response:</p><div style={{display:"flex",flexWrap:"wrap",gap:8}}>{["commitment","reminder","escalation","payment_link","opt_out"].map(t=><button key={t} onClick={()=>rehearsal(t)} style={{border:"1px solid #cadbd4",borderRadius:8,padding:"8px 10px",background:"white"}}>{actionNames[t]}</button>)}</div></div>}
        {proposal&&<div style={{padding:16,borderRadius:12,border:"1px solid #9bc3b0",background:"#f0f7f3"}}><small style={{color:"#2b6e57"}}>{mode==="rehearsal"?"Scripted proposal":"Suggested by AI"}</small><h3 style={{margin:"6px 0"}}>{actionNames[proposal.type]||proposal.type}</h3><p style={{margin:"5px 0 12px"}}>{proposal.summary}</p>{["commitment","reminder"].includes(proposal.type)&&<label>Confirm follow-up date<input type="date" min={today()} style={inputStyle} value={proposal.date||""} onChange={e=>updateProposal({...proposal,date:e.target.value})}/></label>}<p style={{fontSize:12}}>Confirm to store this outcome. No actual message, call or payment is sent.</p><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="primary-button" disabled={busy||!canSave||(["commitment","reminder"].includes(proposal.type)&&!proposal.date)} onClick={confirm}>Confirm and record</button><button disabled={busy} onClick={()=>{updateProposal(null);phaseTo("ready");setAudio("");if(autoRef.current&&modeRef.current==="live")startRef.current?.()}}>Dismiss</button></div></div>}
        {recorded&&<div role="status" style={{background:"#e5f5e9",color:"#17663d",padding:12,borderRadius:8}}>Outcome saved. See Activity history and the updated collection queue.</div>}
        {error&&<div role="alert" style={{color:"#a53022",background:"#fff2f0",borderRadius:8,padding:12,fontSize:13}}>{error}</div>}
      </div>
    </div>
  </section>;
}

function Dashboard(){
  const [customers,setCustomers]=useState([]),[invoices,setInvoices]=useState([]),[actions,setActions]=useState([]);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
  const [search,setSearch]=useState(""),[filter,setFilter]=useState("All"),[form,setForm]=useState({...blank,preferred_language:"en"}),[mode,setMode]=useState(""),[csv,setCSV]=useState([]);
  const [selected,setSelected]=useState(null),[payment,setPayment]=useState({id:"",amount:""}),[activityAvailable,setActivityAvailable]=useState(false);
  async function refresh(){
    setLoading(true);
    try{
      const sb=getSupabase();
      const [c,i,a]=await Promise.all([sb.from("customers").select("*").order("business_name"),sb.from("invoices").select("*").order("due_date"),sb.from("collection_actions").select("*").order("created_at",{ascending:false})]);
      if(c.error)throw c.error;if(i.error)throw i.error;
      setCustomers(c.data||[]);setInvoices(i.data||[]);
      setActivityAvailable(!a.error);setActions(a.data||[]);
      if(c.data?.length===1000||i.data?.length===1000)setNotice("Showing up to 1,000 records per table in this MVP.");
    }catch(e){setError(e.message||"Unable to load records.");}
    finally{setLoading(false);}
  }
  useEffect(()=>{refresh()},[]);
  const date=today();
  const groups=customers.map(c=>{
    const list=invoices.filter(i=>i.customer_id===c.id);
    const outstanding=list.reduce((s,i)=>s+Number(i.outstanding_amount),0);
    const late=list.filter(i=>Number(i.outstanding_amount)>0 && age(i.due_date,date)>0);
    const relevant=actions.filter(a=>a.customer_id===c.id);
    const last=relevant[0];
    const latestBlocking=relevant.find(a=>["commitment","reminder","escalation","opt_out"].includes(a.action_type));
    const hold=latestBlocking && (["escalation","opt_out"].includes(latestBlocking.action_type)||latestBlocking.due_date>=date);
    const eligible=(!hold&&!c.calling_suppressed&&c.call_consent)?late.filter(i=>!i.collection_paused):[];
    const status=outstanding===0?"Paid":c.calling_suppressed||latestBlocking?.action_type==="opt_out"?"Do not call":hold&&latestBlocking?.action_type==="escalation"?"Needs attention":hold&&latestBlocking?.action_type==="commitment"?"Committed":hold?"Reminder set":eligible.length?"Ready for call":late.length?"Not eligible":"Not due";
    return {...c,list,late,eligible,outstanding,overdue:late.reduce((s,i)=>s+Number(i.outstanding_amount),0),balance:eligible.reduce((s,i)=>s+Number(i.outstanding_amount),0),status,last};
  });
  const total=groups.reduce((s,c)=>s+c.outstanding,0),overdue=groups.reduce((s,c)=>s+c.overdue,0);
  const queue=groups.filter(c=>c.eligible.length),review=groups.filter(c=>c.status==="Needs attention");
  const committed=groups.filter(c=>c.status==="Committed").reduce((s,c)=>s+c.overdue,0);
  const buckets=[{label:"Not due",test:n=>n<=0},{label:"1–7 days",test:n=>n>=1&&n<=7},{label:"8–14 days",test:n=>n>=8&&n<=14},{label:"15+ days",test:n=>n>=15}].map(b=>({...b,amount:invoices.filter(i=>b.test(age(i.due_date,date))).reduce((s,i)=>s+Number(i.outstanding_amount),0)}));
  const current=groups.find(c=>c.id===selected);
  const shown=groups.filter(c=>(c.business_name+" "+c.customer_code).toLowerCase().includes(search.toLowerCase())&&(filter==="All"||c.status===filter));
  async function importRows(rows,consent=false){
    if(!rows.length)return;
    setBusy(true);setError("");setNotice("");
    let created=0;
    try{
      rows.forEach(validate);
      const sb=getSupabase();
      const seen=new Set(invoices.map(i=>i.invoice_number));
      rows.forEach(r=>{if(seen.has(r.invoice_number))throw Error("Duplicate invoice: "+r.invoice_number);seen.add(r.invoice_number);});
      const map=new Map(customers.map(c=>[c.customer_code,c]));
      const names=new Map();
      rows.forEach(r=>{const prior=map.get(r.customer_code)?.business_name||names.get(r.customer_code);if(prior&&prior!==r.business_name)throw Error("Customer code has conflicting business name: "+r.customer_code);names.set(r.customer_code,r.business_name)});
      for(const r of rows){
        if(!map.has(r.customer_code)){
          const {data,error}=await sb.from("customers").insert({customer_code:r.customer_code,business_name:r.business_name,contact_name:r.contact_name||null,email:r.email||null,phone:r.phone||null,preferred_language:r.preferred_language||"en",call_consent:consent}).select().single();
          if(error)throw error;map.set(r.customer_code,data);created++;
        }
      }
      const {error}=await sb.from("invoices").insert(rows.map(r=>({customer_id:map.get(r.customer_code).id,invoice_number:r.invoice_number,due_date:r.due_date,invoice_amount:Number(r.invoice_amount),outstanding_amount:Number(r.outstanding_amount)})));
      if(error)throw error;
      setNotice(rows.length+" invoice(s) saved.");setForm({...blank,preferred_language:"en"});setCSV([]);setMode("");
    }catch(e){setError((e.message||"Import failed.")+(created?" "+created+" customer(s) were created; retry invoices after checking records.":""));}
    finally{await refresh();setBusy(false);}
  }
  async function toggleConsent(c){
    setError("");setBusy(true);
    try{const {error}=await getSupabase().from("customers").update({call_consent:!c.call_consent}).eq("id",c.id);if(error)throw error;await refresh();}
    catch(e){setError(e.message)}finally{setBusy(false)}
  }
  async function recordPayment(e){
    e.preventDefault();setBusy(true);setError("");
    try{const inv=invoices.find(i=>i.id===payment.id);const a=Number(payment.amount);
      if(!inv||!Number.isFinite(a)||a<=0||a>Number(inv.outstanding_amount)||!/^\d+(\.\d{1,2})?$/.test(payment.amount))throw Error("Enter a payment not exceeding the outstanding amount.");
      const {data,error}=await getSupabase().from("invoices").update({outstanding_amount:Math.round((Number(inv.outstanding_amount)-a)*100)/100}).eq("id",inv.id).eq("outstanding_amount",inv.outstanding_amount).select("id");
      if(error)throw error;if(!data?.length)throw Error("Invoice changed; refresh and retry.");
      setPayment({id:"",amount:""});await refresh();setNotice("External payment recorded. No money was transferred.");
    }catch(e){setError(e.message)}finally{setBusy(false)}
  }
  function openAgent(c){setSelected(c.id);setMode("agent");setTimeout(()=>document.getElementById("voice-session")?.scrollIntoView({behavior:"smooth",block:"start"}),100);}
  async function saveAction(proposal,messages,rehearsal=false){
    if(!current||!proposal||!activityAvailable||!current.eligible.length)return false;
    setBusy(true);setError("");
    try{
      const type=proposal.type;if(!["commitment","reminder","escalation","payment_link","opt_out","no_answer"].includes(type))throw Error("Invalid action.");
      const due=proposal.date||null;
      if(["commitment","reminder"].includes(type)&&(!due||due<date||!/^\d{4}-\d{2}-\d{2}$/.test(due)))throw Error("Confirm a valid future date.");
      const sb=getSupabase();
      const {error}=await sb.from("collection_actions").insert({customer_id:current.id,action_type:type,due_date:due,summary:(rehearsal?"[Rehearsal] ":"")+String(proposal.summary||"").slice(0,1000),transcript:messages,invoice_ids:current.eligible.map(i=>i.id)});
      if(error)throw error;
      setNotice(type==="payment_link"?"Demo payment link available in Activity history. No payment or email sent.":"Action recorded.");await refresh();return true;
    }catch(e){setError(e.message);return false}finally{setBusy(false)}
  }
  function template(){
    const csv=fields.join(",")+"\nC001,Demo Traders,Test Contact,,,ta,DEMO-001,2026-12-15,25000,25000\nC001,Demo Traders,Test Contact,,,ta,DEMO-002,2026-12-22,12000,12000";
    const url=URL.createObjectURL(new Blob([csv],{type:"text/csv"}));const a=document.createElement("a");a.href=url;a.download="vasool-template.csv";a.click();URL.revokeObjectURL(url);
  }
  const metrics=[["Total outstanding",money(total),"Across all customers","neutral"],["Overdue balance",money(overdue),"Past invoice due date","warning"],["Payment commitments",money(committed),"Outstanding with active commitment","success"],["Needs attention",review.length,"Human review required","danger"]];
  return <div className="app-shell"><aside className="sidebar"><div className="brand"><span className="brand-mark">V</span><strong>vasool AI</strong></div><div className="workspace">Collection workspace</div><nav className="navigation" aria-label="Main navigation"><a className="nav-item active" href="#overview">Overview</a><a className="nav-item" href="#collections">Customers and invoices</a><a className="nav-item" href="#agent">AI collections</a><a className="nav-item" href="#attention">Needs attention</a><a className="nav-item" href="#activity">Activity history</a></nav><div className="sidebar-footer"><span className="avatar">AC</span><div><strong>Accounts team</strong><small>Hackathon demo</small></div></div></aside>
  <main className="main-content" id="overview"><header className="topbar"><span>Workspace / Collections</span><div style={{display:"flex",gap:10,alignItems:"center"}}><span className="demo-label">Test data only</span><SignOutButton/></div></header>
  <div className="page-content"><div className="page-heading"><div><h1>Collections overview</h1><p>{date} · India standard time</p></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="primary-button" onClick={()=>{setMode("manual");setError("")}}>+ Add invoice</button><button className="primary-button" onClick={()=>{setMode("csv");setError("")}}>Import CSV</button></div></div>
  {error&&<div role="alert" className="panel" style={{color:"#b42318",marginBottom:12}}>{error}</div>}{notice&&<div role="status" className="panel" style={{color:"#14594c",marginBottom:12}}>{notice}</div>}
  {loading&&<p>Loading workspace...</p>}
  <section className="metrics-grid">{metrics.map(([label,value,detail,tone])=><article key={label} className={"metric-card "+tone}><span>{label}</span><strong className="metric-value">{value}</strong><small>{detail}</small></article>)}</section>
  <div className="overview-grid"><section className="panel"><div className="panel-heading"><h2>Outstanding by aging</h2><p>Invoice balances by due date</p></div><div className="aging-chart">{buckets.map(b=><div className="aging-row" key={b.label}><span>{b.label}</span><div className="bar-track"><div className="bar-fill" style={{width:(b.amount/Math.max(1,...buckets.map(x=>x.amount))*100)+"%"}}/></div><strong>{money(b.amount)}</strong></div>)}</div></section>
  <section className="panel agent-panel" id="agent"><div className="panel-heading"><h2>AI collection queue</h2><p>Overdue, consented and unpaused invoices</p></div><div className="agent-number">{queue.length}</div><p>Customers ready for a demo conversation</p><strong>{money(queue.reduce((s,c)=>s+c.balance,0))} eligible</strong><div className="agent-status">Microphone-based conversation · no outbound calls</div></section></div>
  {mode==="manual"&&<section className="panel"><div className="panel-heading"><h2>Add customer invoice</h2><p>Existing customer codes reuse the customer. New codes create a customer.</p></div><form onSubmit={e=>{e.preventDefault();importRows([form],false)}}><div style={gridStyle}>{fields.map(k=><label key={k}>{labels[k]}<input style={inputStyle} type={k==="due_date"?"date":k==="email"?"email":"text"} value={form[k]} onChange={e=>setForm(p=>({...p,[k]:e.target.value}))}/></label>)}</div><div style={{display:"flex",gap:8,marginTop:16}}><button className="primary-button" disabled={busy}>Save invoice</button><button type="button" onClick={()=>setMode("")}>Cancel</button></div></form></section>}
  {mode==="csv"&&<section className="panel"><h2>Import outstanding invoices</h2><p>Use fictional records only. Customer consent defaults to off.</p><button onClick={template}>Download CSV template</button><input type="file" accept=".csv,text/csv" onChange={async e=>{setError("");setCSV([]);try{const f=e.target.files[0];if(f){if(f.size>1000000)throw Error("Maximum 1MB CSV.");setCSV(parseCSV(await f.text()));}}catch(err){setError(err.message)}}}/><p>{csv.length} rows ready to validate and save.</p>{csv.length>0&&<div className="table-wrapper"><table className="collection-table"><thead><tr><th>Customer</th><th>Invoice</th><th>Due</th><th>Outstanding</th></tr></thead><tbody>{csv.slice(0,10).map((r,i)=><tr key={i}><td>{r.business_name}</td><td>{r.invoice_number}</td><td>{r.due_date}</td><td>{r.outstanding_amount}</td></tr>)}</tbody></table></div>}<button className="primary-button" disabled={!csv.length||busy} onClick={()=>importRows(csv)}>Import invoices</button> <button onClick={()=>setMode("")}>Cancel</button></section>}
  <section className="panel" id="collections"><div className="panel-heading"><h2>Collection workspace</h2><p>Invoices grouped by customer. Select a customer to inspect invoices or enable test-call consent.</p></div><div className="table-toolbar"><input className="search-input" placeholder="Search customers..." value={search} onChange={e=>setSearch(e.target.value)}/><select className="status-filter" value={filter} onChange={e=>setFilter(e.target.value)}>{["All","Ready for call","Committed","Reminder set","Needs attention","Not eligible","Not due","Paid","Do not call"].map(s=><option key={s}>{s}</option>)}</select><button onClick={refresh} disabled={loading}>Refresh</button></div>
  <div className="table-wrapper"><table className="collection-table"><thead><tr><th>Customer</th><th>Invoices</th><th>Outstanding</th><th>Eligible</th><th>Status</th><th>Actions</th></tr></thead><tbody>{shown.map(c=><tr key={c.id}><td><div className="customer-name"><span className="avatar">{c.business_name.slice(0,2).toUpperCase()}</span><strong>{c.business_name}</strong></div></td><td>{c.list.length}</td><td>{money(c.outstanding)}</td><td>{money(c.balance)}</td><td><span className={"status "+c.status.toLowerCase().replaceAll(" ","-")}>{c.status}</span></td><td><button onClick={()=>{setSelected(c.id);setMode("details")}}>Details</button> {c.eligible.length>0&&<button className="primary-button" onClick={()=>openAgent(c)}>Start AI conversation</button>}</td></tr>)}{!shown.length&&<tr><td colSpan={6}>{loading?"Loading...":"No matching customers. Add an invoice or import the demo CSV."}</td></tr>}</tbody></table></div></section>
  {mode==="details"&&current&&<section className="panel"><div className="panel-heading"><h2>{current.business_name}</h2><p>{current.customer_code} · {current.preferred_language} · {current.list.length} invoices</p></div><label><input type="checkbox" checked={current.call_consent} disabled={busy} onChange={()=>toggleConsent(current)}/> Confirm consent for a fictional/authorized test conversation</label><div className="table-wrapper"><table className="collection-table"><thead><tr><th>Invoice</th><th>Due date</th><th>Amount</th><th>Outstanding</th><th>Action</th></tr></thead><tbody>{current.list.map(i=><tr key={i.id}><td>{i.invoice_number}</td><td>{i.due_date}</td><td>{money(i.invoice_amount)}</td><td>{money(i.outstanding_amount)}</td><td>{Number(i.outstanding_amount)>0&&<button onClick={()=>setPayment({id:i.id,amount:""})}>Record payment</button>}</td></tr>)}</tbody></table></div>{payment.id&&<form onSubmit={recordPayment}><label>Amount already paid <input value={payment.amount} onChange={e=>setPayment(p=>({...p,amount:e.target.value}))} style={inputStyle} required/></label><button className="primary-button" disabled={busy}>Confirm external payment</button></form>}<button onClick={()=>setMode("")}>Close</button></section>}
  {mode==="agent"&&current&&<VoiceSession key={current.id} customer={current} onSave={saveAction} onClose={()=>setMode("")} canSave={activityAvailable} busy={busy}/>}
  <section className="panel" id="attention"><div className="panel-heading"><h2>Needs attention</h2><p>Exceptions requiring accounts team review.</p></div>{review.map(c=><div className="attention-item" key={c.id}><div><strong>{c.business_name}</strong><p>{c.last?.summary}</p></div><strong>{money(c.overdue)}</strong></div>)}{!review.length&&<p>No open exceptions.</p>}</section>
  <section className="panel" id="activity"><div className="panel-heading"><h2>Activity history</h2><p>{activityAvailable?"Recorded agent actions and outcomes":"Activity storage is not configured yet."}</p></div>{actions.slice(0,30).map(a=><div key={a.id} className="attention-item"><div><strong>{customers.find(c=>c.id===a.customer_id)?.business_name} · {a.action_type.replaceAll("_"," ")}</strong><p>{a.summary}{a.due_date?" · "+a.due_date:""}</p>{Array.isArray(a.transcript)&&a.transcript.length>0&&<details style={{margin:"8px 0",fontSize:13}}><summary>View conversation transcript</summary>{a.transcript.map((m,i)=><p key={i}><strong>{m.role==="assistant"?"Vasool AI":"Customer"}: </strong>{m.content}</p>)}</details>}{a.action_type==="payment_link"&&<a href={"/pay/demo?ref="+a.id} target="_blank" rel="noreferrer">Open simulated payment link</a>}</div><small>{new Date(a.created_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</small></div>)}{activityAvailable&&!actions.length&&<p>No recorded actions yet.</p>}</section>
  </div></main></div>
}
export default function DashboardPage(){return <AuthGate><Dashboard/></AuthGate>}
