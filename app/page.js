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
  const [realtime,setRealtime]=useState(true),[partial,setPartial]=useState("");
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
    if(proposalRef.current&&["opt_out","escalation","no_answer"].includes(proposalRef.current.type)){phaseTo("review");return}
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
    if(mode==="live"){try{const AC=window.AudioContext||window.webkitAudioContext;if(AC){speakerCtx.current=new AC();await speakerCtx.current.resume()}}catch{speakerCtx.current?.close().catch(()=>{});speakerCtx.current=null;rtRef.current=false;setRealtime(false)}}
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
      setError("Realtime recognition unavailable. Switching to standard hands-free; please repeat your last sentence.");if(autoRef.current)startRecording();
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
          if(body.event==="delta"){setPartial(body.text||"");continue} if(body.event==="error")throw Error(body.message||"Response interrupted"); if(body.event==="reply"){setPartial("");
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
      const fd=new FormData();fd.set("customerId",customer.id);fd.set("text",text);fd.set("history",JSON.stringify(historyRef.current.slice(-24)));fd.set("language",langRef.current);if(speakerCtx.current?.state==="running")fd.set("stream","1");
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
          meterRef.current=setInterval(()=>{if(rec.state!=="recording")return;analyser.getByteTimeDomainData(samples);let sum=0;for(const v of samples)sum+=((v-128)/128)**2;const rms=Math.sqrt(sum/samples.length);setLevel(Math.min(100,Math.round(rms*420)));if(rms>0.018){lastVoice=Date.now();voiceFrames++;if(voiceFrames>=2)voiceDetected=true}if(autoRef.current&&voiceDetected&&Date.now()-lastVoice>750&&Date.now()-started>650)rec.stop()},100)}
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
        <label style={{display:"flex",gap:8,alignItems:"start",fontSize:13}}><input type="checkbox" checked={realtime} disabled={locked||mode==="rehearsal"||!auto} onChange={e=>setRealtime(e.target.checked)}/>Realtime microphone streaming (automatic fallback)</label>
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
          {phase==="recording"&&<><div role="meter" aria-label="Microphone sound level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={level} style={{height:54,display:"flex",alignItems:"center",justifyContent:"center",gap:4,background:"#e8f2ec",borderRadius:10,padding:8}}>{Array.from({length:29},(_,n)=><span key={n} style={{width:4,height:Math.max(4,level/100*(12+32*Math.abs(Math.sin(n*.73))))+"px",borderRadius:4,background:"#369b7d",transition:"height .1s"}}/>)}</div><button className="primary-button" onClick={stopMic} style={{background:"#b42318"}}>{rtRef.current?"Switch to standard microphone":mode==="rehearsal"?"Stop recording":auto?"Stop & send now":"Stop recording & send"}</button><small>{rtRef.current?"Live transcription — pause naturally to send.":auto?"Automatically sends after a short pause. Up to 20 seconds per reply.":"Stop when finished. Up to 20 seconds per reply."}</small>{mode==="live"&&<button onClick={pauseForText} style={{background:"white",border:"1px solid #c7d8d0",padding:8,borderRadius:8}}>Pause microphone / type instead</button>}</>}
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
          {partial&&<div style={{color:"#547269",fontSize:13,fontStyle:"italic"}}>{phase==="recording"?"Listening: ":"Agent: "}{partial}</div>}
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

  const [view,setView]=useState("overview"),[invoiceQuery,setInvoiceQuery]=useState(""),[invoiceFilter,setInvoiceFilter]=useState("All"),[resetConfirm,setResetConfirm]=useState(false),[activityQuery,setActivityQuery]=useState("");
  const sections=[["overview","Overview","◫"],["customers","Customers","◉"],["invoices","Invoices","▤"],["agent","AI collections","◌"],["followups","Follow-ups","◷"],["attention","Needs attention","◇"],["activity","Activity history","≡"],["settings","Demo settings","⚙"]];
  function navigate(next){setView(next);setMode("");setSelected(null);setPayment({id:"",amount:""});setError("");setNotice("");window.location.hash=next;window.scrollTo({top:0,behavior:"smooth"})}
  useEffect(()=>{const sync=()=>{let h=window.location.hash.slice(1);if(h==="collections")h="customers";if(sections.some(s=>s[0]===h))setView(h)};sync();window.addEventListener("hashchange",sync);return()=>window.removeEventListener("hashchange",sync)},[]);
  async function demoOperation(op){
    setBusy(true);setError("");setNotice("");
    try{const {data,error}=await getSupabase().rpc("vasool_demo_workspace",{p_mode:op});if(error)throw error;
      setResetConfirm(false);setMode("");setSelected(null);setPayment({id:"",amount:""});await refresh();
      setNotice(data?.existing?"Demo data is already loaded. Reset to restore the original scenarios.":(op==="reset"?"Demo workspace restored. ":"")+data.customers+" fictional customer(s) and "+data.invoices+" invoice(s) added.");
    }catch(e){setError(e.message||"Demo setup failed.")}
    finally{setBusy(false)}
  }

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
  function openAgent(c){setView("agent");window.location.hash="agent";setSelected(c.id);setMode("agent");setTimeout(()=>document.getElementById("voice-session")?.scrollIntoView({behavior:"smooth",block:"start"}),100);}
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

  const titles={overview:["Collections overview","Monitor receivables and prioritize overdue accounts."],customers:["Customers","Manage customer balances, consent and collection status."],invoices:["Invoices","Track individual invoices and outstanding payments."],agent:["AI collections","Select eligible customers for multilingual voice conversations."],followups:["Follow-ups","Review upcoming commitments and callback reminders."],attention:["Needs attention","Review exceptions that need your accounts team."],activity:["Activity history","Review recorded conversations and outcomes."],settings:["Demo settings","Prepare and restore a repeatable demonstration."]};
  const currentTitle=mode==="agent"&&current?["AI conversation","Review the eligible invoices and speak with the multilingual collection agent."]:titles[view]||titles.overview;
  const scheduled=groups.filter(c=>["Committed","Reminder set"].includes(c.status));
  const invoiceRows=invoices.filter(i=>{const customer=customers.find(c=>c.id===i.customer_id);const status=Number(i.outstanding_amount)===0?"Paid":age(i.due_date,date)>0?"Overdue":"Not due";return (invoiceFilter==="All"||status===invoiceFilter)&&((i.invoice_number+" "+(customer?.business_name||"")).toLowerCase().includes(invoiceQuery.toLowerCase()))});
  const statusBadge=s=><span className={"status "+s.toLowerCase().replaceAll(" ","-")}>{s}</span>;
  const customerCell=c=><div className="customer-name"><span className="avatar v2-avatar">{c.business_name.slice(0,2).toUpperCase()}</span><div><strong>{c.business_name}</strong><small className="v2-sub">{c.contact_name||c.customer_code}</small></div></div>;
  const details=c=>{setSelected(c.id);setMode("details");setPayment({id:"",amount:""});setTimeout(()=>document.getElementById("customer-details")?.scrollIntoView({behavior:"smooth",block:"start"}),50)};
  const queueTable=(rows,short=false)=><div className="table-wrapper"><table className="collection-table v2-table"><thead><tr><th>Customer</th><th>Language</th><th>Invoices</th><th>Outstanding</th><th>Eligible balance</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rows.slice(0,short?5:rows.length).map(c=><tr key={c.id}><td>{customerCell(c)}</td><td>{voiceLanguages[c.preferred_language]||"Not set"}</td><td>{c.list.length}</td><td className="v2-money">{money(c.outstanding)}</td><td className="v2-money">{money(c.balance)}</td><td>{statusBadge(c.status)}</td><td><div className="v2-row-actions"><button className="v2-link-button" onClick={()=>details(c)}>Details</button>{c.eligible.length>0&&<button className="primary-button v2-small" onClick={()=>openAgent(c)}>Start conversation</button>}</div></td></tr>)}{!rows.length&&<tr><td colSpan={7}>{loading?"Loading records…":"No matching customers. Load demo data in Demo settings to create eligible cases."}</td></tr>}</tbody></table></div>;
  return <div className="app-shell v2-shell">
    <style>{".v2-shell{background:#f2f6f4;color:#20382f}.v2-shell .v2-sidebar{background:#14352e;width:246px;min-width:246px;padding:24px 14px}.v2-shell .brand{padding:0 8px 24px;font-size:22px}.v2-workspace{display:flex;align-items:center;gap:10px;padding:12px 9px;background:#25493f;border:1px solid #446257;border-radius:10px;margin:0 4px 22px;color:#eef9f4}.v2-workspace-mark{background:#397b65;color:white;border-radius:8px;padding:10px;font-weight:700;font-size:12px}.v2-workspace strong,.v2-workspace small{display:block;font-size:12px}.v2-workspace small{color:#b9cfc5;margin-top:4px}.v2-shell .v2-nav{width:100%;display:flex;align-items:center;gap:10px;text-align:left;border:0;background:transparent;border-radius:8px;padding:12px 10px;color:#c1d5cd;font-size:13px}.v2-shell .v2-nav.active{background:#315e50;color:white;box-shadow:inset 3px 0 #70d1ad}.v2-nav-icon{width:20px;font-size:18px;text-align:center}.v2-nav small{margin-left:auto;background:#3d6a5b;color:white;padding:3px 7px;border-radius:6px}.v2-shell .v2-main{min-width:0}.v2-shell .v2-topbar{background:white;border-bottom:1px solid #e0e8e2;padding:15px 30px;min-height:62px;font-size:13px}.v2-shell .v2-content{max-width:1500px;padding:28px 30px;display:flex;flex-direction:column;gap:20px}.v2-shell .v2-heading{margin-bottom:0;gap:18px;align-items:flex-start}.v2-heading h1{font-size:30px;letter-spacing:-1px;margin:0}.v2-heading p,.v2-panel-head p{color:#6a8076;margin:5px 0;font-size:13px}.v2-row-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.v2-secondary,.v2-link-button,.v2-danger{border:1px solid #d2dfd7;border-radius:8px;background:white;padding:9px 12px;font-weight:600;color:#2f5445;cursor:pointer}.v2-link-button{border:0;background:transparent;padding:6px;color:#1e755b;text-decoration:underline;text-underline-offset:3px}.v2-danger{background:#a62d25;color:white;border:0}.v2-shell .primary-button{background:#21654f;color:white;border-radius:8px;font-weight:600}.v2-shell .primary-button:hover{background:#174e3d}.v2-small{padding:7px 9px!important;font-size:12px!important;white-space:nowrap}.v2-metrics{margin:0;gap:14px}.v2-shell .metric-card{border:1px solid #dfe8e2;background:white;padding:18px;min-height:126px;box-shadow:0 2px 6px #163a2d06;border-radius:12px}.v2-kpi-label{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}.v2-kpi-dot{width:8px;height:8px;border-radius:50%;background:#679e8b}.v2-shell .metric-card.warning .v2-kpi-dot{background:#d09c53}.v2-shell .metric-card.danger .v2-kpi-dot{background:#bd6258}.v2-shell .metric-value{font-size:clamp(19px,2vw,29px);letter-spacing:-.7px;margin:8px 0;font-variant-numeric:tabular-nums}.v2-shell .v2-panel{border:1px solid #dde7df;background:white;border-radius:13px;box-shadow:0 2px 8px #163a2d07;padding:22px;margin:0;min-width:0}.v2-overview{display:grid;grid-template-columns:1.55fr 1fr;gap:18px}.v2-aging-total{display:flex;flex-direction:column;gap:4px;margin:20px 0}.v2-aging-total strong{font-size:31px;letter-spacing:-1px}.v2-aging-total span{font-size:12px;color:#75877c}.v2-stacked{display:flex;height:15px;overflow:hidden;border-radius:6px;background:#edf2ef;margin-bottom:14px}.v2-age-row{display:grid;grid-template-columns:1fr auto 44px;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid #eff3ef;font-size:13px}.v2-age-row span{display:flex;align-items:center;gap:8px}.v2-age-row i{width:9px;height:9px;border-radius:3px}.v2-age-row small{text-align:right;color:#6d8276}.v2-shell .v2-agent-hero{background:#e5f1eb;display:flex;flex-direction:column;gap:10px}.v2-queue-number{font-size:56px;line-height:1;color:#195e47;letter-spacing:-2px}.v2-queue-amount{border-top:1px solid #c7ddd2;margin-top:5px;padding-top:14px;display:flex;flex-direction:column;gap:4px}.v2-queue-amount strong{font-size:23px;color:#225e4b}.v2-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;background:white;border:1px solid #dfe8e2;border-radius:11px;padding:16px}.v2-stats>div{display:flex;flex-direction:column;gap:8px;padding:4px 12px;border-right:1px solid #e4ebe5}.v2-stats>div:last-child{border:0}.v2-stats span{font-size:12px;color:#718277}.v2-stats strong{font-size:20px;font-variant-numeric:tabular-nums}.v2-panel-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:17px}.v2-panel-head h2{font-size:18px;margin:0;color:#203c32}.v2-shell .v2-table{white-space:nowrap;font-size:13px}.v2-shell .v2-table th{text-align:left;background:#f1f6f3;color:#5c7568;padding:12px 10px;border-top:1px solid #e2ebe5;font-size:11px;letter-spacing:.2px}.v2-shell .v2-table td{padding:14px 10px;border-bottom:1px solid #e8efeb}.v2-shell .v2-table tr:hover td{background:#f8fbf9}.v2-shell .v2-sub{display:block;margin-top:4px;color:#788a7f;font-size:11px}.v2-shell .v2-avatar{background:#dceddf;color:#256148}.v2-money{font-variant-numeric:tabular-nums}.v2-shell .status{font-weight:600;font-size:11px;border-radius:20px;padding:5px 8px}.v2-shell .status.overdue,.v2-shell .status.needs-attention{background:#fff0e7;color:#ac562c}.v2-shell .status.paid,.v2-shell .status.ready-for-call{background:#e0f3e8;color:#287555}.v2-shell .status.committed,.v2-shell .status.reminder-set{background:#e9effb;color:#446297}.v2-shell .status.do-not-call{background:#fae6e4;color:#a83432}.v2-empty-banner{display:flex;justify-content:space-between;gap:16px;align-items:center;background:#e5f3ea;border:1px solid #a7cbb6;border-radius:12px;padding:16px 18px}.v2-empty-banner p{margin:6px 0;color:#466957;font-size:13px}.v2-settings-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}.v2-settings-grid article{border:1px solid #dce7df;padding:18px;border-radius:12px;display:flex;flex-direction:column;gap:10px}.v2-settings-grid h3{margin:0;font-size:17px}.v2-settings-grid p{font-size:13px;color:#6a8076;line-height:1.6;flex:1}.v2-notice,.v2-alert{padding:14px;border:1px solid #b1d2bd;background:#e7f5ea;border-radius:9px;color:#24634a}.v2-alert{background:#fff1ef;border-color:#efcbc5;color:#9c352a}.v2-detail-info{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:14px;margin:18px 0}.v2-detail-info small,.v2-detail-info strong{display:block;overflow-wrap:anywhere}.v2-detail-info small{color:#788980;margin-bottom:5px}.v2-consent{display:flex;align-items:center;gap:8px;padding:12px;background:#f0f6f2;border-radius:8px}.v2-activity{display:grid;grid-template-columns:14px 1fr auto;gap:12px;padding:15px 0;border-bottom:1px solid #e6eeea;align-items:start}.v2-activity-dot{width:9px;height:9px;border-radius:100%;background:#5b9d81;margin-top:6px}.v2-activity p,.v2-activity small,.v2-activity details{font-size:12px;color:#657e70}.v2-activity p{margin:6px 0}.v2-shell #voice-session{box-shadow:0 8px 30px #234e3520;border-radius:14px}.v2-shell #voice-session>header{background:#143c31!important}.v2-shell button:focus-visible{outline:3px solid #78bc99;outline-offset:2px}@media(max-width:1000px){.v2-shell .v2-sidebar{width:200px;min-width:200px}.v2-shell .v2-content{padding:20px}.v2-overview{grid-template-columns:1fr}.v2-stats{grid-template-columns:repeat(2,1fr)}}@media(max-width:700px){.v2-shell{display:block}.v2-shell .v2-sidebar{width:100%;min-width:0;position:relative;height:auto}.v2-shell .navigation{display:grid;grid-template-columns:repeat(2,1fr)}.v2-shell .sidebar-footer{display:none}.v2-shell .v2-content{padding:14px}.v2-heading{flex-direction:column}.v2-shell .v2-topbar{padding:12px}.v2-panel-head{flex-wrap:wrap}.v2-activity{grid-template-columns:10px 1fr}.v2-activity small{grid-column:2}.v2-empty-banner{flex-direction:column;align-items:flex-start}.v2-shell .v2-panel{padding:14px}}"}</style>
    <aside className="sidebar v2-sidebar"><div className="brand"><span className="brand-mark">V</span><strong>vasool<span style={{color:"#91ddc3"}}> AI</span></strong></div><div className="v2-workspace"><span className="v2-workspace-mark">AC</span><div><strong>Accounts workspace</strong><small>Demo environment</small></div></div><nav className="navigation" aria-label="Main navigation">{sections.map(([key,label,icon])=><button key={key} aria-current={view===key?"page":undefined} className={"nav-item v2-nav "+(view===key?"active":"")} onClick={()=>navigate(key)}><span aria-hidden="true" className="v2-nav-icon">{icon}</span><span>{label}</span>{key==="agent"&&<small>{queue.length}</small>}{key==="attention"&&review.length>0&&<small>{review.length}</small>}</button>)}</nav><div className="sidebar-footer"><span className="avatar">AC</span><div><strong>Accounts team</strong><small>Vasool AI workspace</small></div></div></aside>
    <main className="main-content v2-main"><header className="topbar v2-topbar"><span>Workspace <span style={{color:"#a1aaa6"}}>/</span> <strong>{sections.find(s=>s[0]===view)?.[1]}</strong></span><div className="v2-row-actions"><span className="demo-label">Demo workspace</span><SignOutButton/></div></header>
    <div className="page-content v2-content"><div className="page-heading v2-heading"><div><h1>{currentTitle[0]}</h1><p>{currentTitle[1]}</p></div><div className="v2-row-actions"><button className="v2-secondary" onClick={refresh} disabled={loading||mode==="agent"}>Refresh</button><button className="v2-secondary" onClick={()=>{setMode("csv");setError("")}}>Import CSV</button><button className="primary-button" onClick={()=>{setMode("manual");setError("")}}>+ Add invoice</button></div></div>
    {error&&<div role="alert" className="v2-alert">{error}</div>}{notice&&<div role="status" className="v2-notice">{notice}</div>}{loading&&<p>Loading workspace…</p>}
    {mode==="manual"&&<section className="panel"><div className="panel-heading"><h2>Add customer invoice</h2><p>Existing customer codes reuse the customer. New codes create a customer.</p></div><form onSubmit={e=>{e.preventDefault();importRows([form],false)}}><div style={gridStyle}>{fields.map(k=><label key={k}>{labels[k]}<input style={inputStyle} type={k==="due_date"?"date":k==="email"?"email":"text"} value={form[k]} onChange={e=>setForm(p=>({...p,[k]:e.target.value}))}/></label>)}</div><div style={{display:"flex",gap:8,marginTop:16}}><button className="primary-button" disabled={busy}>Save invoice</button><button type="button" onClick={()=>setMode("")}>Cancel</button></div></form></section>}
    {mode==="csv"&&<section className="panel"><h2>Import outstanding invoices</h2><p>Use fictional records only. Customer consent defaults to off.</p><button onClick={template}>Download CSV template</button><input type="file" accept=".csv,text/csv" onChange={async e=>{setError("");setCSV([]);try{const f=e.target.files[0];if(f){if(f.size>1000000)throw Error("Maximum 1MB CSV.");setCSV(parseCSV(await f.text()));}}catch(err){setError(err.message)}}}/><p>{csv.length} rows ready to validate and save.</p>{csv.length>0&&<div className="table-wrapper"><table className="collection-table"><thead><tr><th>Customer</th><th>Invoice</th><th>Due</th><th>Outstanding</th></tr></thead><tbody>{csv.slice(0,10).map((r,i)=><tr key={i}><td>{r.business_name}</td><td>{r.invoice_number}</td><td>{r.due_date}</td><td>{r.outstanding_amount}</td></tr>)}</tbody></table></div>}<button className="primary-button" disabled={!csv.length||busy} onClick={()=>importRows(csv)}>Import invoices</button> <button onClick={()=>setMode("")}>Cancel</button></section>}
    {view==="overview"&&<>
      {!queue.length&&<div className="v2-empty-banner"><div><strong>No customers ready for follow-up</strong><p>Load a fresh fictional dataset or add one test customer to demonstrate a conversation.</p></div><button className="primary-button" disabled={busy} onClick={()=>navigate("settings")}>Prepare demo</button></div>}
      <section className="metrics-grid v2-metrics">{metrics.map(([label,value,detail,tone])=><article key={label} className={"metric-card "+tone}><div className="v2-kpi-label"><span>{label}</span><span className="v2-kpi-dot"/></div><strong className="metric-value">{value}</strong><small>{detail}</small></article>)}</section>
      <div className="v2-overview"><section className="panel v2-panel"><div className="panel-heading"><h2>Receivables aging</h2><p>Outstanding balance grouped by days past due</p></div><div className="v2-aging-total"><strong>{money(total)}</strong><span>Total receivables</span></div><div className="v2-stacked">{buckets.map((b,i)=><span key={b.label} title={b.label+": "+money(b.amount)} style={{width:(total?b.amount/total*100:0)+"%",background:["#77b69f","#2b8a72","#dfb165","#c77a46"][i]}}/>)}</div><div className="aging-chart">{buckets.map((b,i)=><div className="v2-age-row" key={b.label}><span><i style={{background:["#77b69f","#2b8a72","#dfb165","#c77a46"][i]}}/>{b.label}</span><strong>{money(b.amount)}</strong><small>{total?Math.round(b.amount/total*100):0}%</small></div>)}</div></section>
      <section className="panel v2-panel v2-agent-hero"><div className="panel-heading"><h2>AI collection queue</h2><p>Eligible and consented customers</p></div><strong className="v2-queue-number">{queue.length}</strong><span>Ready for a conversation</span><div className="v2-queue-amount"><small>Eligible balance</small><strong>{money(queue.reduce((s,c)=>s+c.balance,0))}</strong></div><button className="primary-button" onClick={()=>navigate("agent")}>View AI collection queue →</button><small>Microphone-based demo · no outbound calls</small></section></div>
      <div className="v2-stats"><div><span>Customers</span><strong>{customers.length}</strong></div><div><span>Invoices</span><strong>{invoices.length}</strong></div><div><span>Paid invoices</span><strong>{invoices.filter(i=>Number(i.outstanding_amount)===0).length}</strong></div><div><span>Upcoming follow-ups</span><strong>{scheduled.length}</strong></div></div>
      <section className="panel v2-panel"><div className="v2-panel-head"><div><h2>Priority collections</h2><p>Highest eligible balance first</p></div><button className="v2-secondary" onClick={()=>navigate("agent")}>View all</button></div>{queueTable([...queue].sort((a,b)=>b.balance-a.balance),true)}</section>
      <section className="panel v2-panel"><div className="v2-panel-head"><div><h2>Upcoming follow-ups</h2><p>Active payment commitments and callbacks</p></div><button className="v2-secondary" onClick={()=>navigate("followups")}>View all</button></div>{scheduled.slice(0,4).map(c=><div className="attention-item" key={c.id}><div><strong>{c.business_name}</strong><p>{c.status} · {c.last?.due_date||"See details"}</p></div><strong>{money(c.overdue)}</strong></div>)}{!scheduled.length&&<p>No upcoming reminders or commitments.</p>}</section>
    </>}
    {view==="customers"&&<section className="panel v2-panel"><div className="v2-panel-head"><div><h2>All customers</h2><p>{shown.length} of {customers.length} customers</p></div></div><div className="table-toolbar"><input className="search-input" placeholder="Search customers..." value={search} onChange={e=>setSearch(e.target.value)}/><select className="status-filter" value={filter} onChange={e=>setFilter(e.target.value)}>{["All","Ready for call","Committed","Reminder set","Needs attention","Not eligible","Not due","Paid","Do not call"].map(s=><option key={s}>{s}</option>)}</select></div>{queueTable(shown)}</section>}
    {view==="invoices"&&<section className="panel v2-panel"><div className="v2-panel-head"><div><h2>All invoices</h2><p>{invoiceRows.length} of {invoices.length} invoices</p></div></div><div className="table-toolbar"><input className="search-input" placeholder="Search invoice or customer..." value={invoiceQuery} onChange={e=>setInvoiceQuery(e.target.value)}/><select className="status-filter" value={invoiceFilter} onChange={e=>setInvoiceFilter(e.target.value)}>{["All","Overdue","Not due","Paid"].map(s=><option key={s}>{s}</option>)}</select></div><div className="table-wrapper"><table className="collection-table v2-table"><thead><tr><th>Invoice</th><th>Customer</th><th>Due date</th><th>Amount</th><th>Outstanding</th><th>Status</th><th>Action</th></tr></thead><tbody>{invoiceRows.map(i=>{const c=groups.find(c=>c.id===i.customer_id);const status=Number(i.outstanding_amount)===0?"Paid":age(i.due_date,date)>0?"Overdue":"Not due";return <tr key={i.id}><td><strong>{i.invoice_number}</strong></td><td>{c?.business_name}</td><td>{i.due_date}</td><td>{money(i.invoice_amount)}</td><td>{money(i.outstanding_amount)}</td><td>{statusBadge(status)}</td><td>{c&&<button className="v2-link-button" onClick={()=>details(c)}>View details</button>}</td></tr>})}{!invoiceRows.length&&<tr><td colSpan={7}>No matching invoices.</td></tr>}</tbody></table></div></section>}
    {view==="agent"&&mode!=="agent"&&<section className="panel v2-panel"><div className="v2-panel-head"><div><h2>Ready for follow-up</h2><p>{queue.length} eligible customers · {money(queue.reduce((s,c)=>s+c.balance,0))} eligible balance</p></div><button className="v2-secondary" onClick={()=>navigate("settings")}>Demo settings</button></div>{queueTable([...queue].sort((a,b)=>b.balance-a.balance))}</section>}
    {view==="followups"&&<section className="panel v2-panel"><div className="v2-panel-head"><div><h2>Scheduled follow-ups</h2><p>Active commitments and reminders</p></div></div><div className="table-wrapper"><table className="collection-table v2-table"><thead><tr><th>Customer</th><th>Outcome</th><th>Follow-up date</th><th>Overdue balance</th><th>Details</th></tr></thead><tbody>{scheduled.map(c=>{const a=actions.find(a=>a.customer_id===c.id&&["commitment","reminder"].includes(a.action_type));return <tr key={c.id}><td>{customerCell(c)}</td><td>{statusBadge(c.status)}</td><td>{a?.due_date}</td><td>{money(c.overdue)}</td><td><button className="v2-link-button" onClick={()=>details(c)}>Details</button></td></tr>})}{!scheduled.length&&<tr><td colSpan={5}>No active follow-ups.</td></tr>}</tbody></table></div></section>}
    {view==="attention"&&<section className="panel v2-panel"><div className="v2-panel-head"><div><h2>Exceptions for review</h2><p>{review.length} customers require human intervention</p></div></div>{review.map(c=><div className="attention-item" key={c.id}><div>{customerCell(c)}<p>{c.last?.summary}</p></div><strong>{money(c.overdue)}</strong><button className="v2-secondary" onClick={()=>details(c)}>Review</button></div>)}{!review.length&&<p>No open exceptions.</p>}</section>}
    {view==="activity"&&<section className="panel v2-panel"><div className="v2-panel-head"><div><h2>Collection activity</h2><p>{actions.length} recorded events</p></div><input className="search-input" value={activityQuery} onChange={e=>setActivityQuery(e.target.value)} placeholder="Search activity..."/></div>{actions.filter(a=>((customers.find(c=>c.id===a.customer_id)?.business_name||"")+" "+a.action_type+" "+a.summary).toLowerCase().includes(activityQuery.toLowerCase())).map(a=><div key={a.id} className="v2-activity"><span className="v2-activity-dot"/><div><div className="v2-row-actions"><strong>{customers.find(c=>c.id===a.customer_id)?.business_name}</strong><span className="status">{actionNames[a.action_type]||a.action_type}</span></div><p>{a.summary}{a.due_date?" · "+a.due_date:""}</p>{Array.isArray(a.transcript)&&a.transcript.length>0&&<details><summary>View conversation transcript</summary>{a.transcript.map((m,i)=><p key={i}><strong>{m.role==="assistant"?"Vasool AI":"Customer"}: </strong>{m.content}</p>)}</details>}{a.action_type==="payment_link"&&<a href={"/pay/demo?ref="+a.id} target="_blank" rel="noreferrer">Open simulated payment link</a>}</div><small>{new Date(a.created_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</small></div>)}{!actions.length&&<p>No recorded activity.</p>}</section>}
    {view==="settings"&&<section className="panel v2-panel"><div className="v2-panel-head"><div><h2>Demo data management</h2><p>Realistic fictional scenarios stored in your database. No real calls, payments, or emails.</p></div></div><div className="v2-settings-grid"><article><h3>Load demo data</h3><p>25 customers, 80 invoices, overdue balances, paid records, commitments, callbacks and disputes.</p><button className="primary-button" disabled={busy} onClick={()=>demoOperation("load")}>Load demo data</button></article><article><h3>Add a test customer</h3><p>Create one new consented customer with three overdue invoices for immediate practice.</p><button className="primary-button" disabled={busy} onClick={()=>demoOperation("add")}>Add test customer</button></article><article><h3>Reset demo data</h3><p>Restore generated customers and invoices, clearing their demo conversation outcomes. Existing manually created customers are preserved.</p><button className="v2-secondary" disabled={busy} onClick={()=>setResetConfirm(true)}>Reset demo data</button>{resetConfirm&&<div className="v2-alert"><strong>Reset generated demo records?</strong><p>Generated demo actions and transcripts will be removed. Manual records are protected.</p><div className="v2-row-actions"><button className="v2-danger" disabled={busy} onClick={()=>demoOperation("reset")}>Confirm reset</button><button onClick={()=>setResetConfirm(false)}>Cancel</button></div></div>}</article></div></section>}
    {mode==="details"&&current&&<section className="panel v2-panel" id="customer-details"><div className="v2-panel-head"><div><h2>{current.business_name}</h2><p>{current.customer_code} · {voiceLanguages[current.preferred_language]||"Language not set"}</p></div><div className="v2-row-actions">{current.eligible.length>0&&<button className="primary-button" onClick={()=>openAgent(current)}>Start AI conversation</button>}<button className="v2-secondary" onClick={()=>setMode("")}>Close</button></div></div><div className="v2-stats"><div><span>Outstanding</span><strong>{money(current.outstanding)}</strong></div><div><span>Overdue</span><strong>{money(current.overdue)}</strong></div><div><span>Eligible balance</span><strong>{money(current.balance)}</strong></div><div><span>Status</span>{statusBadge(current.status)}</div></div><div className="v2-detail-info"><div><small>Contact name</small><strong>{current.contact_name||"Not set"}</strong></div><div><small>Email</small><strong>{current.email||"Not set"}</strong></div><div><small>Phone</small><strong>{current.phone||"Not set (demo)"}</strong></div></div><label className="v2-consent"><input type="checkbox" checked={current.call_consent} disabled={busy} onChange={()=>toggleConsent(current)}/> Confirm consent for fictional/authorized test conversation</label><h3>Invoices</h3><div className="table-wrapper"><table className="collection-table v2-table"><thead><tr><th>Invoice</th><th>Due date</th><th>Amount</th><th>Outstanding</th><th>Action</th></tr></thead><tbody>{current.list.map(i=><tr key={i.id}><td>{i.invoice_number}</td><td>{i.due_date}</td><td>{money(i.invoice_amount)}</td><td>{money(i.outstanding_amount)}</td><td>{Number(i.outstanding_amount)>0&&<button onClick={()=>setPayment({id:i.id,amount:""})}>Record payment</button>}</td></tr>)}</tbody></table></div>{payment.id&&<form onSubmit={recordPayment}><label>Amount already paid <input value={payment.amount} onChange={e=>setPayment(p=>({...p,amount:e.target.value}))} style={inputStyle} required/></label><button className="primary-button" disabled={busy}>Confirm external payment</button></form>}<h3>Collection timeline</h3>{actions.filter(a=>a.customer_id===current.id).map(a=><div key={a.id} className="attention-item"><div><strong>{actionNames[a.action_type]||a.action_type}</strong><p>{a.summary}</p></div><small>{a.due_date||new Date(a.created_at).toLocaleDateString("en-IN")}</small></div>)}{!actions.some(a=>a.customer_id===current.id)&&<p>No prior collection actions.</p>}</section>}
    {mode==="agent"&&current&&<><VoiceSession key={current.id} customer={current} onSave={saveAction} onClose={()=>setMode("")} canSave={activityAvailable} busy={busy}/><section className="panel v2-panel"><div className="v2-panel-head"><div><h2>Invoice context</h2><p>Only these eligible, overdue invoices are included in the collection conversation.</p></div><strong>{money(current.balance)}</strong></div><div className="table-wrapper"><table className="collection-table v2-table"><thead><tr><th>Invoice</th><th>Due date</th><th>Days overdue</th><th>Outstanding</th></tr></thead><tbody>{current.eligible.map(i=><tr key={i.id}><td>{i.invoice_number}</td><td>{i.due_date}</td><td>{age(i.due_date,date)} days</td><td>{money(i.outstanding_amount)}</td></tr>)}{!current.eligible.length&&<tr><td colSpan={4}>No remaining eligible invoices after the recorded outcome.</td></tr>}</tbody></table></div></section></>}
    </div></main></div>

}
export default function DashboardPage(){return <AuthGate><Dashboard/></AuthGate>}
