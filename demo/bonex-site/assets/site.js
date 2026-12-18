(function(){
"use strict";
var d=document,html=d.documentElement;
// analytics stub: privacy-conscious events only (no form contents)
window.dataLayer=window.dataLayer||[];
function track(name,extra){var e={event:name,page:location.pathname};if(extra)for(var k in extra)e[k]=extra[k];window.dataLayer.push(e)}
d.addEventListener("click",function(e){var a=e.target.closest("[data-track]");if(a)track(a.getAttribute("data-track"))});

// background: a slow field of fine lines (one static frame under reduced motion)
// background: slow indigo light folding like silk, with fine contour lines (WebGL; the 2D line field below is the fallback)
(function(){var c=d.querySelector(".bgl");if(!c||!c.getContext)return;var gl=null;try{gl=c.getContext("webgl",{antialias:false,alpha:false,powerPreference:"low-power"})}catch(e){}
 if(!gl)return;var ext=gl.getExtension("OES_standard_derivatives");
 var fs=(ext?"#extension GL_OES_standard_derivatives : enable\n":"")+"precision highp float;uniform vec2 r;uniform float t;uniform float s;uniform vec2 m;"+
 "float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}"+
 "float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}"+
 "float fb(vec2 p){float a=.5,v=0.;for(int i=0;i<4;i++){v+=a*n(p);p=p*2.03+vec2(17.3,9.1);a*=.5;}return v;}"+
 "void main(){vec2 uv=gl_FragCoord.xy/r;vec2 p=(gl_FragCoord.xy-.5*r)/r.y;p.y+=s;"+
 "vec2 q=vec2(fb(p*1.15+vec2(0.,t*.030)),fb(p*1.15+vec2(5.2,1.3)-vec2(t*.024,0.)));"+
 "float f=fb(p*.95+1.9*q+vec2(t*.012,-t*.016));"+
 "vec3 base=vec3(.976,.982,.992),ind=vec3(0.,.227,.439),gla=vec3(.404,.525,.722);"+
 "float a=smoothstep(.24,.76,f);vec3 col=mix(base,mix(base,gla,.30),a*a);"+
 "col=mix(col,ind,.05*pow(smoothstep(.52,.90,f),2.));"+
 "col=mix(col,gla,.10*pow(max(0.,1.-abs(q.x-q.y)*3.2),3.)*a);"+
 "float k=f*13.;"+(ext?"float w=fwidth(k)*1.1;float l=1.-smoothstep(0.,w,abs(fract(k)-.5));":"float l=1.-smoothstep(0.,.035,abs(fract(k)-.5));")+
 "col=mix(col,ind,l*(.05+.09*a));"+
 "vec2 dm=(gl_FragCoord.xy-m)/r.y;col=mix(col,gla,.10*exp(-dot(dm,dm)*5.));"+
 "float v=smoothstep(1.25,.25,length((uv-.5)*vec2(1.15,1.)));col=mix(col*vec3(.94,.955,.975),col,v);"+
 "gl_FragColor=vec4(col,1.);}";
 function sh(type,src){var o=gl.createShader(type);gl.shaderSource(o,src);gl.compileShader(o);return gl.getShaderParameter(o,gl.COMPILE_STATUS)?o:null}
 var v=sh(gl.VERTEX_SHADER,"attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}"),f=sh(gl.FRAGMENT_SHADER,fs);if(!v||!f)return;
 var pr=gl.createProgram();gl.attachShader(pr,v);gl.attachShader(pr,f);gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS))return;gl.useProgram(pr);
 var b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
 var la=gl.getAttribLocation(pr,"a");gl.enableVertexAttribArray(la);gl.vertexAttribPointer(la,2,gl.FLOAT,false,0,0);
 c._gl=true;var ur=gl.getUniformLocation(pr,"r"),ut=gl.getUniformLocation(pr,"t"),us=gl.getUniformLocation(pr,"s"),um=gl.getUniformLocation(pr,"m");
 var still=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches,sc=1,t0=performance.now(),last=0,mx=-9999,my=-9999,tx=-9999,ty=-9999,lost=false;
 function size(){var w=window.innerWidth,hh=window.innerHeight;sc=(w<760?.55:.7)*Math.min(window.devicePixelRatio||1,1.5);c.width=Math.max(2,Math.round(w*sc));c.height=Math.max(2,Math.round(hh*sc));gl.viewport(0,0,c.width,c.height);draw(performance.now())}
 function draw(now){if(lost)return;mx+=(tx-mx)*.06;my+=(ty-my)*.06;gl.uniform2f(ur,c.width,c.height);gl.uniform1f(ut,still?40:(now-t0)/1000+40);gl.uniform1f(us,window.scrollY*.00042);gl.uniform2f(um,mx*sc,c.height-my*sc);gl.drawArrays(gl.TRIANGLES,0,3)}
 function loop(now){if(!d.hidden&&now-last>32){last=now;draw(now)}requestAnimationFrame(loop)}
 c.addEventListener("webglcontextlost",function(e){e.preventDefault();lost=true});
 window.addEventListener("resize",size);
 if(window.matchMedia&&window.matchMedia("(pointer:fine)").matches)window.addEventListener("pointermove",function(e){tx=e.clientX;ty=e.clientY;if(mx<-999){mx=tx;my=ty}},{passive:true});
 size();if(!still)requestAnimationFrame(loop);else window.addEventListener("scroll",function(){draw(t0)},{passive:true})})();
(function(){var c=d.querySelector(".bgl");if(!c||!c.getContext||c._gl)return;var x=c.getContext("2d"),w=0,h=0,dpr=1,t0=performance.now(),last=0,
 still=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches,small=false;
 function size(){dpr=Math.min(window.devicePixelRatio||1,1.5);w=window.innerWidth;h=window.innerHeight;small=w<760;c.width=w*dpr;c.height=h*dpr;x.setTransform(dpr,0,0,dpr,0,0);draw(performance.now())}
 function draw(now){var t=(now-t0)/1000,sy=window.scrollY*0.0009,n=small?7:11,step=small?14:10;x.clearRect(0,0,w,h);x.lineWidth=1;
  for(var i=0;i<n;i++){var k=i/(n-1),base=h*(0.08+k*0.9),a=h*(0.05+0.05*Math.sin(i*1.7));
   x.strokeStyle="rgba(0,58,112,"+(0.10+0.13*Math.abs(Math.sin(i*2.3+1))).toFixed(3)+")";x.beginPath();
   for(var px=-20;px<=w+20;px+=step){var u=px/w,y=base+a*Math.sin(u*3.1+t*0.11+i*0.9+sy)+a*0.45*Math.sin(u*7.3-t*0.07+i*2.1-sy*1.6);px===-20?x.moveTo(px,y):x.lineTo(px,y)}
   x.stroke()}}
 function loop(now){if(!d.hidden&&now-last>33){last=now;draw(now)}requestAnimationFrame(loop)}
 window.addEventListener("resize",size);size();if(!still)requestAnimationFrame(loop);else window.addEventListener("scroll",function(){draw(t0)},{passive:true})})();

// hero film: desktop only, never under reduced motion or data saver; the poster stays otherwise
(function(){var v=d.querySelector(".hero video[data-src]");if(!v)return;var red=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches,save=navigator.connection&&navigator.connection.saveData;
 if(red||save||window.innerWidth<=760)return;v.src=v.getAttribute("data-src");var p=v.play();if(p&&p.catch)p.catch(function(){});
 d.addEventListener("visibilitychange",function(){d.hidden?v.pause():v.play().catch(function(){})})})();

// header compacts on scroll
var hdr=d.querySelector(".hdr");
function onScroll(){if(hdr)hdr.classList.toggle("scrolled",window.scrollY>24)}
window.addEventListener("scroll",onScroll,{passive:true});onScroll();

// mobile menu
var mnav=d.getElementById("mnav"),burger=d.querySelector(".burger"),closeBtn=mnav&&mnav.querySelector(".mclose");
function setMenu(open){if(!mnav)return;mnav.classList.toggle("open",open);burger.setAttribute("aria-expanded",open?"true":"false");mnav.setAttribute("aria-hidden",open?"false":"true");d.body.style.overflow=open?"hidden":"";
 if(open){mnav.removeAttribute("inert");closeBtn.focus()}else{mnav.setAttribute("inert","");burger.focus()}}
if(burger){burger.addEventListener("click",function(){setMenu(true)});closeBtn.addEventListener("click",function(){setMenu(false)});
 d.addEventListener("keydown",function(e){if(e.key==="Escape"&&mnav.classList.contains("open"))setMenu(false)});
 mnav.addEventListener("keydown",function(e){if(e.key!=="Tab")return;var f=mnav.querySelectorAll("a,button");var first=f[0],last=f[f.length-1];
  if(e.shiftKey&&d.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&d.activeElement===last){e.preventDefault();first.focus()}})}

// body map tabs (tabs + hotspots share state)
var bm=d.querySelector("[data-bodymap]");
if(bm){var tabs=[].slice.call(bm.querySelectorAll("[role=tab]")),hots=[].slice.call(bm.querySelectorAll(".hot"));
 function sel(id,focus){tabs.forEach(function(t){var on=t.dataset.region===id;t.setAttribute("aria-selected",on);t.tabIndex=on?0:-1;if(on&&focus)t.focus();var p=d.getElementById(t.getAttribute("aria-controls"));if(p)p.hidden=!on});
  hots.forEach(function(h){h.setAttribute("aria-selected",h.dataset.region===id)});track("bodymap_select",{region:id})}
 tabs.forEach(function(t,i){t.addEventListener("click",function(){sel(t.dataset.region)});
  t.addEventListener("keydown",function(e){var k=e.key,n=null,rtl=html.dir==="rtl";if(k==="ArrowRight")n=rtl?i-1:i+1;if(k==="ArrowLeft")n=rtl?i+1:i-1;if(k==="Home")n=0;if(k==="End")n=tabs.length-1;
   if(n!==null){e.preventDefault();n=(n+tabs.length)%tabs.length;sel(tabs[n].dataset.region,true)}})});
 hots.forEach(function(h){h.addEventListener("click",function(){sel(h.dataset.region)})})}

// doctor filter
var df=d.querySelector("[data-docfilter]");
if(df){var fs=df.querySelector("#f-spec"),fl=df.querySelector("#f-lang"),items=[].slice.call(d.querySelectorAll("[data-doc]")),none=d.getElementById("f-none"),live=d.getElementById("f-live");
 function apply(){var s=fs.value,l=fl.value,n=0;items.forEach(function(it){var ok=(!s||it.dataset.spec.split(" ").indexOf(s)>-1)&&(!l||it.dataset.lang.split(" ").indexOf(l)>-1);it.hidden=!ok;if(ok)n++});none.hidden=n>0;live.textContent=n+""}
 fs.addEventListener("change",apply);fl.addEventListener("change",apply)}

// specialties: the photo follows the row you are on (scroll, hover or keyboard focus)
var sp=d.querySelector("[data-sp]");
if(sp){var rows=[].slice.call(sp.querySelectorAll(".sp-row")),pics=[].slice.call(sp.querySelectorAll(".sp-pic")),cnt=sp.querySelector(".sp-count b"),act=0,hov=false,tk=false;
 function on(i){if(i===act)return;act=i;rows.forEach(function(r,k){r.classList.toggle("on",k===i)});pics.forEach(function(p,k){p.classList.toggle("on",k===i);p.classList.toggle("was",k<i)});if(cnt)cnt.textContent=(i<9?"0":"")+(i+1)}
 rows.forEach(function(r,i){r.addEventListener("pointerenter",function(e){if(e.pointerType==="mouse"){hov=true;on(i)}});r.addEventListener("focus",function(){on(i)})});
 sp.addEventListener("pointerleave",function(){hov=false});
 function pick(){tk=false;if(hov||window.innerWidth<=900)return;var mid=window.innerHeight*0.46,best=0,bd=1e9;rows.forEach(function(r,i){var b=r.getBoundingClientRect(),dd=Math.abs(b.top+b.height/2-mid);if(dd<bd){bd=dd;best=i}});on(best)}
 window.addEventListener("scroll",function(){if(!tk){tk=true;requestAnimationFrame(pick)}},{passive:true})}

// reviews: one quote at a time, slow crossfade, pausable
var qs=d.querySelector("[data-quotes]");
if(qs){var items=[].slice.call(qs.querySelectorAll(".q")),cur=0,timer=null,paused=false,pb=d.querySelector(".qp"),
  red=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
 function show(n){cur=(n+items.length)%items.length;items.forEach(function(q,i){var on=i===cur;q.classList.toggle("on",on);q.setAttribute("aria-hidden",on?"false":"true")})}
 function play(){clearInterval(timer);if(!paused&&!red)timer=setInterval(function(){show(cur+1)},8000)}
 // auto-advance is silent for screen readers; manual steps are announced
 qs.setAttribute("aria-live","off");
 d.querySelectorAll(".qb").forEach(function(b){b.addEventListener("click",function(){qs.setAttribute("aria-live","polite");show(cur+(b.dataset.q==="next"?1:-1));play()})});
 if(red&&pb)pb.hidden=true;
 if(pb)pb.addEventListener("click",function(){paused=!paused;pb.textContent=paused?pb.dataset.lPlay:pb.dataset.lPause;pb.setAttribute("aria-pressed",paused?"true":"false");play()});
 qs.addEventListener("mouseenter",function(){clearInterval(timer)});qs.addEventListener("mouseleave",play);
 qs.addEventListener("focusin",function(){clearInterval(timer)});qs.addEventListener("focusout",play);
 new IntersectionObserver(function(es){es.forEach(function(en){en.isIntersecting?play():clearInterval(timer)})}).observe(qs)}

// booking request
var form=d.getElementById("bookform");
if(form){var T=JSON.parse(d.getElementById("i18n").textContent);
 var q=new URLSearchParams(location.search);["specialty","doctor"].forEach(function(k){var v=q.get(k),el=form.elements[k];if(v&&el&&[].some.call(el.options,function(o){return o.value===v}))el.value=v});
 var date=form.elements.date,today=new Date();today.setMinutes(today.getMinutes()-today.getTimezoneOffset());date.min=today.toISOString().slice(0,10);
 var started=false;form.addEventListener("input",function(){if(!started){started=true;track("form_start")}});
 function fld(name){return form.querySelector('[data-field="'+name+'"]')}
 function mark(name,bad){var f=fld(name);if(!f)return;f.classList.toggle("bad",bad);var i=f.querySelector("input,select,textarea");if(i)i.setAttribute("aria-invalid",bad?"true":"false")}
 var steps=[].slice.call(form.querySelectorAll(".fstep")),marks=[].slice.call(d.querySelectorAll(".fsteps li")),box0=d.getElementById("formerr");
 function go(n,focus){steps.forEach(function(st,i){st.hidden=i!==n});marks.forEach(function(m,i){m.classList.toggle("on",i===n);m.classList.toggle("done",i<n);if(i===n)m.setAttribute("aria-current","step");else m.removeAttribute("aria-current")});
  if(focus){var f=steps[n].querySelector("select,input,textarea,button");if(f)f.focus({preventScroll:true});var top=form.getBoundingClientRect().top+window.scrollY-140;window.scrollTo({top:top,behavior:"smooth"})}}
 function check(n){var el=form.elements,bad=[];
  if(n===0){var dv=el.date.value,ok=!dv||dv>=date.min;mark("date",!ok);if(!ok)bad.push("date")}
  if(n===1){var nm=el.name.value.trim();mark("name",!nm);if(!nm)bad.push("name");var tl=/^\+?\d{8,15}$/.test(el.tel.value.replace(/[\s()-]/g,""));mark("tel",!tl);if(!tl)bad.push("tel")}
  if(bad.length){box0.hidden=false;box0.textContent=T.err;var f=fld(bad[0]).querySelector("input,select,textarea");if(f)f.focus();return false}box0.hidden=true;return true}
 function summary(){var el=form.elements,tw=form.querySelector("input[name=time]:checked"),mm=form.querySelector("input[name=method]:checked");
  var rows=[[T.spec,el.specialty.options[el.specialty.selectedIndex].text],[T.doc,el.doctor.options[el.doctor.selectedIndex].text],[T.date,el.date.value||"-"],[T.time,tw?tw.parentNode.textContent.trim():"-"],[T.name,el.name.value.trim()],[T.tel,el.tel.value.trim()],[T.method,mm?mm.parentNode.textContent.trim():"-"]];
  var dl=d.getElementById("fsum");dl.innerHTML="";rows.forEach(function(r){var dt=d.createElement("dt"),dd=d.createElement("dd");dt.textContent=r[0];dd.textContent=r[1];dl.appendChild(dt);dl.appendChild(dd)})}
 if(steps.length){go(0);form.addEventListener("click",function(e){var b=e.target.closest("[data-next],[data-back]");if(!b)return;var n=steps.findIndex(function(s){return !s.hidden});
  if(b.hasAttribute("data-next")){if(!check(n))return;if(n+1===steps.length-1)summary();go(n+1,true);track("form_step",{step:n+2})}else go(n-1,true)})}
 form.addEventListener("submit",function(e){e.preventDefault();var el=form.elements,bad=[];
  var name=el.name.value.trim(),tel=el.tel.value.replace(/[\s()-]/g,""),dv=el.date.value;
  mark("name",!name);if(!name)bad.push("name");
  var telOk=/^\+?\d{8,15}$/.test(tel);mark("tel",!telOk);if(!telOk)bad.push("tel");
  var dateOk=!dv||dv>=date.min;mark("date",!dateOk);if(!dateOk)bad.push("date");
  mark("consent",!el.consent.checked);if(!el.consent.checked)bad.push("consent");
  var box=d.getElementById("formerr");
  if(bad.length){if(steps.length){var st=fld(bad[0]).closest(".fstep");go(steps.indexOf(st))}box.hidden=false;box.textContent=T.err;box.focus();var f=fld(bad[0]).querySelector("input,select,textarea");return}
  box.hidden=true;
  var specT=el.specialty.options[el.specialty.selectedIndex].text,docT=el.doctor.options[el.doctor.selectedIndex].text;
  var tw=form.querySelector("input[name=time]:checked"),twT=tw?tw.parentNode.textContent.trim():"",mm=form.querySelector("input[name=method]:checked");
  var rows=[[T.spec,specT],[T.doc,docT],[T.date,dv||"-"],[T.time,twT||"-"],[T.name,name],[T.tel,el.tel.value.trim()],[T.method,mm?mm.parentNode.textContent.trim():"-"]];
  var dl=d.getElementById("ok-dl");dl.innerHTML="";rows.forEach(function(r){var dt=d.createElement("dt"),dd=d.createElement("dd");dt.textContent=r[0];dd.textContent=r[1];dl.appendChild(dt);dl.appendChild(dd)});
  // WhatsApp text: no note, no medical details
  var msg=T.wa+"\n"+T.name+": "+name+"\n"+T.spec+": "+specT+"\n"+T.doc+": "+docT+(dv?"\n"+T.date+": "+dv:"")+(twT?"\n"+T.time+": "+twT:"");
  d.getElementById("ok-wa").href="https://wa.me/"+T.waNum+"?text="+encodeURIComponent(msg);
  form.hidden=true;var ok=d.getElementById("ok");ok.hidden=false;ok.focus();track("form_submit");window.scrollTo({top:ok.getBoundingClientRect().top+window.scrollY-120})});
 d.getElementById("ok-edit").addEventListener("click",function(){d.getElementById("ok").hidden=true;form.hidden=false;if(steps.length)go(0,true);else form.elements.name.focus()})}
})();
