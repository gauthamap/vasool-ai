"use client";
import { useEffect, useState } from "react";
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
function Dashboard(){
  const [customers,setCustomers]=useState([]),[invoices,setInvoices]=useState([]),[actions,setActions]=useState([]);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
  const [search,setSearch]=useState(""),[filter,setFilter]=useState("All"),[form,setForm]=useState({...blank,preferred_language:"en"}),[mode,setMode]=useState(""),[csv,setCSV]=useState([]);
  const [selected,setSelected]=useState(null),[payment,setPayment]=useState({id:"",amount:""}),[activityAvailable,setActivityAvailable]=useState(false);
  const [agentText,setAgentText]=useState(""),[messages,setMessages]=useState([]),[audio,setAudio]=useState(""),[proposal,setProposal]=useState(null),[agentBusy,setAgentBusy]=useState(false);
  const [recording,setRecording]=useState(null);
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
  function openAgent(c){setSelected(c.id);setMessages([]);setAgentText("");setProposal(null);setAudio("");setMode("agent");}
  async function sendAgent(text=agentText,blob=null){
    if(!current||agentBusy||(!text.trim()&&!blob))return;
    setAgentBusy(true);setError("");setProposal(null);setAudio("");
    try{
      const {data}=await getSupabase().auth.getSession();
      const fd=new FormData();fd.set("customerId",current.id);fd.set("text",text);fd.set("history",JSON.stringify(messages.slice(-8)));
      if(blob)fd.set("audio",blob,"speech.webm");
      const res=await fetch("/api/agent",{method:"POST",headers:{Authorization:"Bearer "+(data.session?.access_token||"")},body:fd});
      const body=await res.json();if(!res.ok)throw Error(body.error||"Agent unavailable");
      setMessages(prev=>[...prev,{role:"user",content:body.transcript||text},{role:"assistant",content:body.reply}]);setAgentText("");setAudio(body.audio||"");setProposal(body.action||null);
    }catch(e){setError(e.message||"Voice agent unavailable.")}
    finally{setAgentBusy(false);}
  }
  async function startRecording(){
    try{const stream=await navigator.mediaDevices.getUserMedia({audio:true});const rec=new MediaRecorder(stream);let chunks=[];rec.ondataavailable=e=>chunks.push(e.data);rec.onstop=()=>{stream.getTracks().forEach(t=>t.stop());setRecording(null);sendAgent("",new Blob(chunks,{type:rec.mimeType}));};rec.start();setRecording(rec);setTimeout(()=>{if(rec.state==="recording")rec.stop()},20000);}
    catch(e){setError("Microphone unavailable. Type a response instead.")}
  }
  async function saveAction(){
    if(!current||!proposal||!activityAvailable)return;
    setBusy(true);setError("");
    try{
      const type=proposal.type;if(!["commitment","reminder","escalation","payment_link","opt_out","no_answer"].includes(type))throw Error("Invalid action.");
      const due=proposal.date||null;
      if(["commitment","reminder"].includes(type)&&(!due||due<date||!/^\d{4}-\d{2}-\d{2}$/.test(due)))throw Error("Confirm a valid future date.");
      const sb=getSupabase();
      const {error}=await sb.from("collection_actions").insert({customer_id:current.id,action_type:type,due_date:due,summary:String(proposal.summary||"").slice(0,1000),transcript:messages,invoice_ids:current.eligible.map(i=>i.id)});
      if(error)throw error;
      if(type==="opt_out"){const {error}=await sb.from("customers").update({calling_suppressed:true}).eq("id",current.id);if(error)throw error;}
      setProposal(null);setNotice(type==="payment_link"?"Demo payment link available in Activity history. No payment or email sent.":"Action recorded.");await refresh();
    }catch(e){setError(e.message)}finally{setBusy(false)}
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
  <section className="panel agent-panel" id="agent"><div className="panel-heading"><h2>AI collection queue</h2><p>Overdue, consented and unpaused invoices</p></div><div className="agent-number">{queue.length}</div><p>Customers ready for a demo conversation</p><strong>{money(queue.reduce((s,c)=>s+c.balance,0))} eligible</strong><div className="agent-status">Browser voice demo · no outbound calls</div></section></div>
  {mode==="manual"&&<section className="panel"><div className="panel-heading"><h2>Add customer invoice</h2><p>Existing customer codes reuse the customer. New codes create a customer.</p></div><form onSubmit={e=>{e.preventDefault();importRows([form],false)}}><div style={gridStyle}>{fields.map(k=><label key={k}>{labels[k]}<input style={inputStyle} type={k==="due_date"?"date":k==="email"?"email":"text"} value={form[k]} onChange={e=>setForm(p=>({...p,[k]:e.target.value}))}/></label>)}</div><div style={{display:"flex",gap:8,marginTop:16}}><button className="primary-button" disabled={busy}>Save invoice</button><button type="button" onClick={()=>setMode("")}>Cancel</button></div></form></section>}
  {mode==="csv"&&<section className="panel"><h2>Import outstanding invoices</h2><p>Use fictional records only. Customer consent defaults to off.</p><button onClick={template}>Download CSV template</button><input type="file" accept=".csv,text/csv" onChange={async e=>{setError("");setCSV([]);try{const f=e.target.files[0];if(f){if(f.size>1000000)throw Error("Maximum 1MB CSV.");setCSV(parseCSV(await f.text()));}}catch(err){setError(err.message)}}}/><p>{csv.length} rows ready to validate and save.</p>{csv.length>0&&<div className="table-wrapper"><table className="collection-table"><thead><tr><th>Customer</th><th>Invoice</th><th>Due</th><th>Outstanding</th></tr></thead><tbody>{csv.slice(0,10).map((r,i)=><tr key={i}><td>{r.business_name}</td><td>{r.invoice_number}</td><td>{r.due_date}</td><td>{r.outstanding_amount}</td></tr>)}</tbody></table></div>}<button className="primary-button" disabled={!csv.length||busy} onClick={()=>importRows(csv)}>Import invoices</button> <button onClick={()=>setMode("")}>Cancel</button></section>}
  <section className="panel" id="collections"><div className="panel-heading"><h2>Collection workspace</h2><p>Invoices grouped by customer. Select a customer to inspect invoices or enable test-call consent.</p></div><div className="table-toolbar"><input className="search-input" placeholder="Search customers..." value={search} onChange={e=>setSearch(e.target.value)}/><select className="status-filter" value={filter} onChange={e=>setFilter(e.target.value)}>{["All","Ready for call","Committed","Reminder set","Needs attention","Not eligible","Not due","Paid","Do not call"].map(s=><option key={s}>{s}</option>)}</select><button onClick={refresh} disabled={loading}>Refresh</button></div>
  <div className="table-wrapper"><table className="collection-table"><thead><tr><th>Customer</th><th>Invoices</th><th>Outstanding</th><th>Eligible</th><th>Status</th><th>Actions</th></tr></thead><tbody>{shown.map(c=><tr key={c.id}><td><div className="customer-name"><span className="avatar">{c.business_name.slice(0,2).toUpperCase()}</span><strong>{c.business_name}</strong></div></td><td>{c.list.length}</td><td>{money(c.outstanding)}</td><td>{money(c.balance)}</td><td><span className={"status "+c.status.toLowerCase().replaceAll(" ","-")}>{c.status}</span></td><td><button onClick={()=>{setSelected(c.id);setMode("details")}}>Details</button> {c.eligible.length>0&&<button className="primary-button" onClick={()=>openAgent(c)}>AI demo</button>}</td></tr>)}{!shown.length&&<tr><td colSpan={6}>{loading?"Loading...":"No matching customers. Add an invoice or import the demo CSV."}</td></tr>}</tbody></table></div></section>
  {mode==="details"&&current&&<section className="panel"><div className="panel-heading"><h2>{current.business_name}</h2><p>{current.customer_code} · {current.preferred_language} · {current.list.length} invoices</p></div><label><input type="checkbox" checked={current.call_consent} disabled={busy} onChange={()=>toggleConsent(current)}/> Confirm consent for a fictional/authorized test conversation</label><div className="table-wrapper"><table className="collection-table"><thead><tr><th>Invoice</th><th>Due date</th><th>Amount</th><th>Outstanding</th><th>Action</th></tr></thead><tbody>{current.list.map(i=><tr key={i.id}><td>{i.invoice_number}</td><td>{i.due_date}</td><td>{money(i.invoice_amount)}</td><td>{money(i.outstanding_amount)}</td><td>{Number(i.outstanding_amount)>0&&<button onClick={()=>setPayment({id:i.id,amount:""})}>Record payment</button>}</td></tr>)}</tbody></table></div>{payment.id&&<form onSubmit={recordPayment}><label>Amount already paid <input value={payment.amount} onChange={e=>setPayment(p=>({...p,amount:e.target.value}))} style={inputStyle} required/></label><button className="primary-button" disabled={busy}>Confirm external payment</button></form>}<button onClick={()=>setMode("")}>Close</button></section>}
  {mode==="agent"&&current&&<section className="panel"><div className="panel-heading"><h2>AI voice collection · {current.business_name}</h2><p>Simulated call, real Sarvam conversation once configured. You play the customer. {money(current.balance)} eligible across {current.eligible.length} invoices.</p></div><div style={{padding:12,background:"#eef5f1",borderRadius:8,marginBottom:12}}>Hello, I am Vasool AI, a virtual collection assistant. Am I speaking with the authorized accounts contact?</div>{messages.map((m,i)=><div key={i} style={{padding:12,marginBottom:8,borderRadius:8,background:m.role==="assistant"?"#eef5f1":"#f5f5f5"}}><strong>{m.role==="assistant"?"Vasool AI":"Customer"}</strong><p>{m.content}</p></div>)}{audio&&<audio controls autoPlay src={"data:audio/wav;base64,"+audio}/>}<textarea style={inputStyle} rows={3} value={agentText} placeholder="Respond as the authorized test customer..." onChange={e=>setAgentText(e.target.value)}/><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="primary-button" disabled={agentBusy||recording||!agentText.trim()} onClick={()=>sendAgent()}>{agentBusy?"Thinking...":"Send response"}</button><button disabled={agentBusy} onClick={()=>recording?recording.stop():startRecording()}>{recording?"Stop recording":"Record voice"}</button><button onClick={()=>setMode("")} disabled={!!recording||agentBusy}>End demo</button></div>{proposal&&<div style={{border:"1px solid #b7d5c7",padding:14,marginTop:14,borderRadius:8}}><strong>Proposed action: {proposal.type.replaceAll("_"," ")}</strong><p>{proposal.summary}</p>{proposal.date&&<p>Date: {proposal.date}</p>}<p>Review before recording. No actual sending or payment processing.</p><button className="primary-button" disabled={busy||!activityAvailable} onClick={saveAction}>Confirm and record</button> <button onClick={()=>setProposal(null)}>Dismiss</button></div>}</section>}
  <section className="panel" id="attention"><div className="panel-heading"><h2>Needs attention</h2><p>Exceptions requiring accounts team review.</p></div>{review.map(c=><div className="attention-item" key={c.id}><div><strong>{c.business_name}</strong><p>{c.last?.summary}</p></div><strong>{money(c.overdue)}</strong></div>)}{!review.length&&<p>No open exceptions.</p>}</section>
  <section className="panel" id="activity"><div className="panel-heading"><h2>Activity history</h2><p>{activityAvailable?"Recorded agent actions and outcomes":"Activity storage is not configured yet."}</p></div>{actions.slice(0,30).map(a=><div key={a.id} className="attention-item"><div><strong>{customers.find(c=>c.id===a.customer_id)?.business_name} · {a.action_type.replaceAll("_"," ")}</strong><p>{a.summary}{a.due_date?" · "+a.due_date:""}</p>{a.action_type==="payment_link"&&<a href={"/pay/demo?ref="+a.id} target="_blank" rel="noreferrer">Open simulated payment link</a>}</div><small>{new Date(a.created_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})}</small></div>)}{activityAvailable&&!actions.length&&<p>No recorded actions yet.</p>}</section>
  </div></main></div>
}
export default function DashboardPage(){return <AuthGate><Dashboard/></AuthGate>}
