"use client";

import {useCallback,useEffect,useState} from "react";
import type {StudioPiece} from "@/lib/studio/pieces";
import {api} from "./api";
import {Section, ToolBtn} from "./kit";

// Estúdio (redesign de 25/11/2026). A peça é composta neste navegador e enviada ao servidor, que confere o tipo
// pelos bytes e guarda por empresa. "Processando" é o estado real no servidor até o arquivo ser aceito.
// Publicar: nenhuma integração disponível hoje publica mídia da empresa; as opções aparecem desativadas.

type Format = "imagem" | "video";
const LABEL:Record<Format,string>={imagem:"Imagem",video:"Vídeo"};

function toBase64(blob:Blob):Promise<string>{
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(",")[1] ?? "");r.onerror=()=>reject(r.error);r.readAsDataURL(blob);});
}
const hueOf=(id:string)=>[...id].reduce((h,c)=>(h*31+c.charCodeAt(0))%360,7);

// Composição no navegador, sem modelo e sem custo: nome da empresa e título sobre a mesma direção de arte.
// O tom vem do id da empresa (estável), para as peças da mesma empresa conversarem entre si.
async function renderPiece(name:string,title:string,format:Format,hue:number) {
  const canvas=document.createElement("canvas");
  canvas.width=800; canvas.height=600;
  const ctx=canvas.getContext("2d")!;
  function draw(time:number) {
    ctx.fillStyle="#121310";ctx.fillRect(0,0,800,600);
    ctx.save();ctx.translate(730,40);ctx.rotate(time*.18);
    for(let i=0;i<12;i++){
      ctx.strokeStyle=`hsl(${hue} 65% ${30+i*2}%)`;ctx.lineWidth=7;
      ctx.strokeRect(-55-i*18,-55-i*18,110+i*36,110+i*36);
    }
    ctx.restore();
    ctx.fillStyle="#ffefe8";ctx.font="bold 25px system-ui";ctx.fillText(name,44,63,530);
    const words=title.split(/\s+/);const lines:string[]=[];let line="";
    ctx.font="600 44px system-ui";
    for(const word of words){if(line && ctx.measureText(line+" "+word).width>675){lines.push(line);line=word;}else line=line ? line+" "+word : word;}
    if(line)lines.push(line);
    const shown=lines.slice(0,5);
    const y=530-(shown.length-1)*54;
    const fade=ctx.createLinearGradient(0,150,0,570);fade.addColorStop(0,"transparent");fade.addColorStop(1,"#121310");ctx.fillStyle=fade;ctx.fillRect(0,150,800,450);
    ctx.fillStyle="#fff";shown.forEach((l,i)=>ctx.fillText(l+(i===4&&lines.length>5?"…":""),44,y+i*54,710));
  }
  draw(0);
  if(format==="imagem") return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error()),"image/png"));
  const mime=["video/mp4","video/webm"].find(t=>typeof MediaRecorder!=="undefined" && MediaRecorder.isTypeSupported(t));
  if(!mime || !canvas.captureStream) throw Error("Este navegador não oferece gravação de vídeo.");
  const stream=canvas.captureStream(24);
  try {
    const recorder=new MediaRecorder(stream,{mimeType:mime});
    return await new Promise<Blob>((resolve,reject)=>{
      const chunks:Blob[]=[];
      recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      const start=performance.now();
      recorder.start();
      const timer=window.setInterval(()=>draw((performance.now()-start)/1000),42);
      const end=window.setTimeout(()=>{if(recorder.state==="recording")recorder.stop();},3000);
      const clear=()=>{clearInterval(timer);clearTimeout(end);};
      recorder.onstop=()=>{clear();if(chunks.length)resolve(new Blob(chunks,{type:recorder.mimeType}));else reject(Error());};
      recorder.onerror=()=>{clear();reject(Error("Falha ao criar o vídeo."));};
    });
  } finally {stream.getTracks().forEach(track=>track.stop());}
}

export function Studio({companyId,name,subject,owner}:{companyId:string;name:string;subject:string;owner:boolean}) {
  const base=`/api/companies/${companyId}/studio`;
  const [format,setFormat]=useState<Format>("imagem");
  const [custom,setCustom]=useState(false);
  const [brief,setBrief]=useState("");
  const [pieces,setPieces]=useState<StudioPiece[]|null>(null);
  const [busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState("");
  const [share,setShare]=useState<string|null>(null);
  const load=useCallback(async()=>{
    const r=await api<{pieces:StudioPiece[]}>(base);
    if(r.ok)setPieces(r.data.pieces); else setError(r.message);
  },[base]);
  useEffect(()=>{
    let live=true;
    void api<{pieces:StudioPiece[]}>(base).then(r=>{if(!live)return;if(r.ok)setPieces(r.data.pieces);else setError(r.message);});
    return ()=>{live=false;};
  },[base]);
  async function create(){
    setBusy("Compondo…");setError("");
    try{
      const ideas=[subject.replace(/^\[Simulação\]\s*/,""),`Conheça a proposta da ${name}`,`Por dentro da ${name}`].filter(Boolean);
      const title=(custom?brief.trim():ideas[Math.floor(Math.random()*ideas.length)]).slice(0,250);
      const blob=await renderPiece(name,title,format,hueOf(companyId));
      setBusy("Enviando…");
      const begun=await api<{id:string}>(base,{format,title,direction:custom?"descrita":"automatica"});
      if(!begun.ok)throw Error(begun.message);
      await load();
      setBusy("Processando…");
      const up=await api(`${base}/${begun.data.id}/file`,{data:await toBase64(blob)});
      if(!up.ok)throw Error(up.message);
      if(custom)setBrief("");
    }catch(err){setError(err instanceof Error && err.message ? err.message : "Não foi possível criar a peça.");}
    finally{setBusy(null);void load();}
  }
  async function remove(id:string){
    if(!window.confirm("Apagar esta peça do Estúdio?"))return;
    const r=await api(`${base}/${id}`,{action:"apagar"});
    if(!r.ok)setError(r.message);
    void load();
  }
  return <>
    <Section id="criacao" title="Nova criação">
      <div className="studio-controls">
        <fieldset><legend>Formato</legend>{(["imagem","video"] as const).map(f=><button type="button" key={f} aria-pressed={format===f} onClick={()=>setFormat(f)}>{LABEL[f]}</button>)}</fieldset>
        <fieldset><legend>Direção criativa</legend><button type="button" aria-pressed={!custom} onClick={()=>setCustom(false)}>Ideia automática</button><button type="button" aria-pressed={custom} onClick={()=>setCustom(true)}>Descrever ideia</button></fieldset>
        {custom && <label>O que você quer criar?<textarea value={brief} maxLength={250} onChange={e=>setBrief(e.target.value)} placeholder={`Ex.: apresente o principal benefício da ${name}`}/></label>}
        <div><button type="button" className="studio-create" disabled={!owner || busy!==null || (custom&&!brief.trim())} onClick={create}>{busy ?? (format==="imagem"?"Criar imagem":"Criar vídeo")}</button></div>
        <small>{owner ? "A peça é montada com o nome da empresa e o tema escolhido, e fica guardada na galeria desta empresa." : "Só o titular da conta cria peças."}</small>
      </div>
    </Section>
    {error && <p role="alert">{error}</p>}
    <Section id="galeria" title="Galeria">{!pieces ? <p role="status">Carregando galeria…</p> : <div className="gallery-grid">{(["imagem","video"] as const).map(f=>{
      const items=pieces.filter(p=>p.format===f && p.status!=="falhou");
      return <section key={f}><h3>{f==="imagem"?"Imagens":"Vídeos"} <small>{items.filter(p=>p.status==="pronta").length}</small></h3>
        {!items.length && <p className="gallery-empty">{f==="imagem"?"Nenhuma imagem criada.":"Nenhum vídeo criado."}</p>}
        {items.map(p=><article key={p.id}>
          {p.status!=="pronta" ? <p role="status" className="gallery-empty">Processando…</p>
            : f==="imagem" ? // eslint-disable-next-line @next/next/no-img-element -- arquivo privado servido pela API com a sessão
            <img src={`${base}/${p.id}/file`} alt={p.title} loading="lazy"/> : <video src={`${base}/${p.id}/file`} controls playsInline preload="metadata"/>}
          <p>{p.title}</p>
          {p.status==="pronta" && <div className="share-options">
            <ToolBtn onClick={()=>setShare(share===p.id?null:p.id)} label={`Publicar ${p.title}`}>Publicar…</ToolBtn>
            {owner && <ToolBtn onClick={()=>remove(p.id)} label={`Apagar ${p.title}`}>Apagar</ToolBtn>}
          </div>}
          {share===p.id && <div className="share-options">
            <ToolBtn disabled title="A conta do Adremai no X publica só texto sobre a empresa">X · mídia ainda não disponível</ToolBtn>
            <ToolBtn disabled>Instagram · Em breve</ToolBtn><ToolBtn disabled>LinkedIn · Em breve</ToolBtn>
          </div>}
        </article>)}</section>;
    })}</div>}</Section>
  </>;
}
