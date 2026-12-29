export default function DemoPaymentPage() {
  return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:24,background:"#f5f7f8"}}>
    <section style={{width:"100%",maxWidth:540,padding:36,border:"1px solid #e3e9e7",borderRadius:16,background:"white",boxShadow:"0 16px 45px #182b2912"}}>
      <div style={{display:"flex",gap:12,alignItems:"center",marginBottom:32}}><span className="brand-mark">V</span><strong>vasool AI</strong></div>
      <span style={{fontSize:12,color:"#14594c",background:"#e6f4ef",padding:"6px 10px",borderRadius:6}}>SIMULATION ONLY</span>
      <h1 style={{fontSize:28,marginTop:18}}>Invoice payment invitation</h1>
      <p style={{lineHeight:1.7,color:"#566660"}}>This fictional payment link is for a hackathon demonstration. It does not connect to a payment provider, access invoice data, or accept money.</p>
      <div style={{padding:16,background:"#f4f7f6",borderRadius:10,margin:"24px 0"}}><strong>No payment required.</strong><p style={{marginTop:8}}>An accounts team member can record an externally verified payment inside the collection workspace.</p></div>
      <a className="primary-button" href="/">Return to Vasool AI</a>
    </section>
  </main>;
}
