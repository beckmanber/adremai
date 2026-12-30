(() => {
 const $=s=>document.querySelector(s), rows=[...document.querySelectorAll('.night li')], reduce=matchMedia('(prefers-reduced-motion:reduce)')
 const times=rows.map(row=>{let [h,m]=row.querySelector('time').textContent.split(':').map(Number);return (h===23?-1:h)*60+m})
 const clock=$('.clock'),c=clock.getContext('2d'),tau=2*Math.PI
 const sun=new Image(),grain=new Image(),ink='#121310',paper='#f5f3e9'
 let last,loading=false,face
 function resizeDial(width){
  const size=Math.min(1080,Math.max(600,Math.ceil(width*devicePixelRatio)))
  if(size!==clock.width){
   clock.width=clock.height=size
   face=null;last=undefined
  }
  c.setTransform(size/600,0,0,size/600,size/2,size/2)
 }
 function loadDial(){
  loading=true
  const invalidate=()=>{face=null;last=undefined;schedule()}
  sun.onload=grain.onload=invalidate
  sun.src='/lp/disco.png';grain.src='/lp/grain.png'
  document.fonts.load('500 53px Fraunces').then(invalidate)
 }
 function circle(g,r,color){
  g.beginPath();g.arc(0,0,r,0,tau);g.fillStyle=color;g.fill()
 }
 function print(){
  face=document.createElement('canvas')
  face.width=face.height=clock.width
  const g=face.getContext('2d')
  g.scale(clock.width/600,clock.width/600);g.translate(300,300)
  circle(g,283,paper);g.clip()
  g.fillStyle=ink
  for(let i=0;i<60;i++){
   g.save();g.rotate(tau*i/60)
   g.fillRect(i%5?-1.4:-3,-266,i%5?2.8:6,i%5?10:19)
   g.restore()
  }
  g.font='500 53px Fraunces, Georgia, serif'
  g.textAlign='center'
  for(let i=1;i<=12;i++){
   const a=tau*i/12,m=g.measureText(String(i))
   g.fillText(String(i),204*Math.sin(a),-204*Math.cos(a)+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2)
  }
  if(grain.naturalWidth){
   g.globalAlpha=.105
   g.fillStyle=g.createPattern(grain,'repeat');g.fillRect(-300,-300,600,600)
  }
 }
 function hand(angle,length,w,color){
  c.save();c.rotate(angle)
  c.shadowColor='rgba(18,19,16,.38)';c.shadowBlur=7;c.shadowOffsetX=3;c.shadowOffsetY=6
  c.fillStyle=color;c.beginPath()
  c.moveTo(-w,22);c.lineTo(-w*.52,-length+9);c.lineTo(0,-length)
  c.lineTo(w*.52,-length+9);c.lineTo(w,22);c.closePath();c.fill()
  c.restore()
 }
 function draw(t){
  if(t===last)return
  last=t
  if(!face)print()
  c.clearRect(-300,-300,600,600)
  c.drawImage(face,-300,-300,600,600)
  // The original sun emerges behind an ink horizon as morning approaches.
  const dawn=clamp((t-240)/180)
  c.save();c.beginPath();c.rect(-110,30,220,88);c.clip()
  if(sun.naturalWidth)c.drawImage(sun,-110,98-42*dawn,220,74)
  c.restore()
  c.fillStyle=ink;c.beginPath();c.moveTo(-110,129)
  c.quadraticCurveTo(0,99,110,129);c.quadraticCurveTo(0,115,-110,129);c.fill()
  hand(t*tau/720,153,10,ink)
  hand(t*tau/60,244,7,'#be5637')
  circle(c,14,ink);circle(c,5,paper)
 }
 const clamp=x=>Math.min(1,Math.max(0,x))
 let pending=false
 function render(){
  pending=false
  const h=$('.horizon').getBoundingClientRect(), mid=innerHeight*.5
  const box=clock.getBoundingClientRect()
  const centers=rows.map(r=>{const b=r.getBoundingClientRect();return b.top+b.height/2})
  const start=Math.min(mid,h.top+scrollY+h.height/2)
  $('.ponto').style.setProperty('--sink',(reduce.matches?0:72*clamp((start-h.top-h.height/2)/start))+'%')
  let pos=0,t=times[0]
  for(let i=1;i<rows.length;i++){
   let f=clamp((mid-centers[i-1])/(centers[i]-centers[i-1]))
   pos+=f;f=clamp((f-.14)/.72);t+=f*f*(3-2*f)*(times[i]-times[i-1])
  }
  rows.forEach((r,i)=>r.classList.toggle('dim',!reduce.matches&&i!==Math.round(pos)))
  if(box.width && box.bottom>0 && box.top<innerHeight)resizeDial(box.width)
  if(!loading && box.width && box.top<innerHeight+450 && box.bottom>-450)loadDial()
  if(box.bottom>0 && box.top<innerHeight)draw(reduce.matches?times[Math.round(pos)]:t)
 }
 function schedule(){if(!pending){pending=true;requestAnimationFrame(render)}}
 addEventListener('scroll',schedule,{passive:true});addEventListener('resize',schedule)
 reduce.addEventListener('change',schedule);document.fonts.ready.then(schedule);render()
 const observer=new IntersectionObserver(entries=>entries.forEach(({target,isIntersecting})=>{
  if(!isIntersecting)return
  observer.unobserve(target)
  if(!reduce.matches)target.animate([{opacity:.25,transform:'translateY(24px)'},{opacity:1,transform:'none'}],{duration:650,easing:'cubic-bezier(.18,.65,.22,1)'})
 }))
 document.querySelectorAll('.fact,#painel .head,.dash li,.panel-copy').forEach(el=>observer.observe(el))
})()
