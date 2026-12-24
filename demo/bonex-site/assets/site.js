(function(){
"use strict";
var d=document,html=d.documentElement;
// analytics stub: privacy-conscious events only (no form contents)
window.dataLayer=window.dataLayer||[];
function track(name,extra){var e={event:name,page:location.pathname};if(extra)for(var k in extra)e[k]=extra[k];window.dataLayer.push(e)}
d.addEventListener("click",function(e){var a=e.target.closest("[data-track]");if(a)track(a.getAttribute("data-track"))});

// header line and shadow once the page has moved
(function(){var h=d.querySelector(".hdr"),on=null,ly=0;function f(){var y=window.scrollY,v=y>40,c=d.documentElement.classList;if(v!==on){on=v;h.classList.toggle("sc",v)}c.toggle("far",y>260);if(Math.abs(y-ly)>6){c.toggle("dn",y>ly&&y+innerHeight<d.documentElement.scrollHeight-120);ly=y}}window.addEventListener("scroll",f,{passive:true});f()})();

// opening screen: headlines take turns, clouds move behind the tower and light travels over its glass
(function(){var h=d.querySelector(".hero");if(!h||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 var q=[].slice.call(h.querySelectorAll(".q")),n=0,held=false,seen=true,hold=h.querySelector(".hold");
 function live(){return !held&&seen&&!d.hidden&&!html.classList.contains("intro-on")}
 setInterval(function(){if(!live())return;q.forEach(function(x){x.classList.remove("off")});q[n].classList.add("off");q[n].classList.remove("on");n=(n+1)%q.length;q[n].classList.add("on")},4600);
 hold.addEventListener("click",function(){held=!held;h.classList.toggle("held",held);hold.setAttribute("aria-pressed",held);hold.setAttribute("aria-label",held?hold.dataset.play:hold.dataset.pause);if(!held)kick()});
 if("IntersectionObserver" in window)new IntersectionObserver(function(es){seen=es[0].isIntersecting;if(seen)kick()}).observe(h);
 d.addEventListener("visibilitychange",kick);
 var c=h.querySelector("canvas"),tall=matchMedia("(max-width: 760px)").matches,g=null,raf=0,draw=null,T=0,last=0,cnt=0,sum=0,low=false;
 function kick(){if(draw&&!raf){last=0;raf=requestAnimationFrame(loop)}}
 // a slow machine gets a smaller layer, then a still one
 function pace(ms){if(ms>400)return;cnt++;sum+=ms;if(cnt<40)return;var m=sum/cnt;cnt=sum=0;if(m<48)return;if(low){draw=null;return}low=true;c.width>>=1;c.height>>=1;g.viewport(0,0,c.width,c.height)}
 function loop(t){raf=0;if(!last)last=t;var dt=Math.min(t-last,60);if(live()){if(dt>=15){pace(t-last);last=t;T+=dt/1000;if(!draw)return;draw(T)}raf=requestAnimationFrame(loop)}else if(html.classList.contains("intro-on")){last=t;raf=requestAnimationFrame(loop)}}
 if(navigator.connection&&navigator.connection.saveData)return;
 c.width=tall?776:1716;c.height=tall?874:888;
 g=c.getContext("webgl",{premultipliedAlpha:true,antialias:false,powerPreference:"low-power"});if(!g)return;
 var fs="precision highp float;varying vec2 v;uniform sampler2D C,M;uniform float t,a;"+
 "float cl(vec2 p,float s,float o,float dir){vec2 w=p+vec2(.011*sin(p.y*8.+t*.35+o),.009*cos(p.x*6.-t*.29+o));vec2 q=vec2(w.x*.5/s*dir-t*.02/s*dir+o,w.y/s);return texture2D(C,q).r*step(0.,q.y)*step(q.y,1.);}"+
 "void main(){vec2 p=vec2(v.x*a,v.y);vec4 k=texture2D(M,v);float m=k.r;"+
 "float far=cl(p*1.02+vec2(0.,.06),.8,.43,1.),near=cl(p,1.02,.08,1.);"+
 "float e=.5+.5*sin(t*.13+p.x*2.);float d=smoothstep(.02,.62,near)*.86+smoothstep(.05,.8,far)*(.34+.22*e);"+
 "float hy=v.y/HZ;d=min(d,.92)*.48*(1.-smoothstep(.56,.86,hy))*smoothstep(-.08,.2,hy);"+
 "vec3 cc=mix(vec3(.985,.99,1.),vec3(1.,.95,.91),smoothstep(.25,.75,hy));"+
 "float A=d*(1.-m);vec3 col=cc*A;"+
 "float gl=smoothstep(.25,.85,k.g);float refl=cl(vec2(p.x*2.2+.3,p.y*.9),1.,.55,-1.);"+
 "float sh=smoothstep(.1,.6,cl(p*.8+vec2(.16,0.),1.,.08,1.));"+
 "float s=fract(t/9.);float y=mix(-.15,1.25,s);float b=(hy+(v.x*a-TX*a)*.55-y);float gn=exp(-b*b*70.)+.35*exp(-b*b*9.);"+
 "m*=smoothstep(TX-.42,TX-.26,v.x)*(1.-smoothstep(.9,1.,hy));float bl=.1*sh*m;A+=bl;col+=m*gl*(vec3(1.,.95,.86)*gn*.26+vec3(.9,.95,1.)*refl*.16);"+
 "float z=fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5)-.5;gl_FragColor=vec4(max(col+z/255.*A,0.),A);}";
 function sh(k,x){var o=g.createShader(k);g.shaderSource(o,x);g.compileShader(o);return o}
 fs=fs.replace(/HZ/g,tall?".917":".905").replace(/TX/g,tall?".782":".784");var P=g.createProgram();g.attachShader(P,sh(g.VERTEX_SHADER,"attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}"));g.attachShader(P,sh(g.FRAGMENT_SHADER,fs));g.linkProgram(P);if(!g.getProgramParameter(P,g.LINK_STATUS))return;g.useProgram(P);
 g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),g.STATIC_DRAW);g.enableVertexAttribArray(0);g.bindAttribLocation(P,0,"p");g.vertexAttribPointer(g.getAttribLocation(P,"p"),2,g.FLOAT,false,0,0);
 g.uniform1i(g.getUniformLocation(P,"C"),0);g.uniform1i(g.getUniformLocation(P,"M"),1);g.uniform1f(g.getUniformLocation(P,"a"),c.width/c.height);var ut=g.getUniformLocation(P,"t");
 function load(u,i,rep){return new Promise(function(ok,no){var m=new Image();m.onload=function(){g.activeTexture(g.TEXTURE0+i);g.bindTexture(g.TEXTURE_2D,g.createTexture());g.texImage2D(g.TEXTURE_2D,0,g.RGB,g.RGB,g.UNSIGNED_BYTE,m);
  g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,rep?g.REPEAT:g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR);ok()};m.onerror=no;m.src=u})}
 c.addEventListener("webglcontextlost",function(){draw=null;c.classList.remove("on")});
 Promise.all([load("/media/cirrus.webp?v=a7153ff1",0,true),load(tall?"/media/day-mask-tall.webp?v=8e590b42":"/media/day-mask.webp?v=c80ab8ca",1,false)]).then(function(){draw=function(x){g.uniform1f(ut,x);g.drawArrays(g.TRIANGLES,0,3)};draw(0);c.classList.add("on");kick()}).catch(function(){})})();

// photos settle and the journey line draws, once. Nothing is hidden while it waits.
(function(){var els=d.querySelectorAll(".st");if(!("IntersectionObserver" in window)){els.forEach(function(x){x.classList.add("in")});return}
 var io=new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting){en.target.classList.add("in");io.unobserve(en.target)}})},{threshold:.15});els.forEach(function(x){io.observe(x)})})();

// mobile menu
var mnav=d.getElementById("mnav"),burger=d.querySelector(".burger"),closeBtn=mnav&&mnav.querySelector(".mclose");
function setMenu(open){if(!mnav)return;mnav.classList.toggle("open",open);burger.setAttribute("aria-expanded",open?"true":"false");mnav.setAttribute("aria-hidden",open?"false":"true");d.body.style.overflow=open?"hidden":"";
 if(open){mnav.removeAttribute("inert");closeBtn.focus()}else{mnav.setAttribute("inert","");burger.focus()}}
if(burger){burger.addEventListener("click",function(){setMenu(true)});closeBtn.addEventListener("click",function(){setMenu(false)});
 d.addEventListener("keydown",function(e){if(e.key==="Escape"&&mnav.classList.contains("open"))setMenu(false)});
 mnav.addEventListener("keydown",function(e){if(e.key!=="Tab")return;var f=mnav.querySelectorAll("a,button");var first=f[0],last=f[f.length-1];
  if(e.shiftKey&&d.activeElement===first){e.preventDefault();last.focus()}else if(!e.shiftKey&&d.activeElement===last){e.preventDefault();first.focus()}})}

// find care by where it hurts
var bm=d.querySelector("[data-bodymap]");
if(bm){var tabs=[].slice.call(bm.querySelectorAll("[role=tab]"));
 var fill=function(){bm.querySelectorAll('[data-srcset],[data-src]').forEach(function(x){['srcset','src'].forEach(function(k){if(x.dataset[k]){x.setAttribute(k,x.dataset[k]);x.removeAttribute('data-'+k)}})})};
 if('IntersectionObserver' in window)new IntersectionObserver(function(es,o){if(es[0].isIntersecting){o.disconnect();setTimeout(fill,500)}},{rootMargin:'300px'}).observe(bm);else fill();
 var sel=function(id,focus){fill();tabs.forEach(function(t){var on=t.dataset.region===id;t.setAttribute("aria-selected",on);t.tabIndex=on?0:-1;if(on&&focus)t.focus();d.getElementById(t.getAttribute("aria-controls")).hidden=!on});track("finder_select",{region:id})};
 tabs.forEach(function(t,i){t.addEventListener("click",function(){sel(t.dataset.region)});
  t.addEventListener("keydown",function(e){var k=e.key,n=null,rtl=html.dir==="rtl";if(k==="ArrowDown")n=i+1;if(k==="ArrowUp")n=i-1;if(k==="ArrowRight")n=rtl?i-1:i+1;if(k==="ArrowLeft")n=rtl?i+1:i-1;if(k==="Home")n=0;if(k==="End")n=tabs.length-1;
   if(n!==null){e.preventDefault();n=(n+tabs.length)%tabs.length;sel(tabs[n].dataset.region,true)}})});
 d.querySelectorAll("[data-go]").forEach(function(a){a.addEventListener("click",function(){sel(a.dataset.go)})})}

// treatments list in the menu
(function(){var h=d.querySelector(".has");if(!h)return;var b=h.querySelector("button");function set(o){h.classList.toggle("open",o);b.setAttribute("aria-expanded",o)}
 b.addEventListener("click",function(){h.classList.remove("shut");set(!h.classList.contains("open"))});d.addEventListener("keydown",function(e){if(e.key!=="Escape")return;h.classList.add("shut");if(h.classList.contains("open")){set(false);b.focus()}});h.addEventListener("mouseleave",function(){h.classList.remove("shut")});h.addEventListener("focusout",function(e){if(!h.contains(e.relatedTarget))set(false)});d.addEventListener("click",function(e){if(!h.contains(e.target))set(false)})})();

// a look round the clinic: its own photographs, one after another
(function(){var t=d.querySelector(".tour"),b=d.querySelector("[data-tour]");if(!t||!b)return;if(!t.showModal){b.hidden=true;return}
 var l=[].slice.call(t.querySelectorAll("li")),n=0,id=0,cap=t.querySelector(".tn"),still=matchMedia("(prefers-reduced-motion: reduce)").matches;
 function to(i){l[n].classList.remove("on");n=(i+l.length)%l.length;l[n].classList.add("on");cap.textContent=l[n].dataset.c+"  ·  "+(n+1)+" / "+l.length}
 function run(){clearInterval(id);if(!still)id=setInterval(function(){to(n+1)},4200)}
 b.addEventListener("click",function(){to(0);t.showModal();run();track("tour_open")});
 t.addEventListener("click",function(e){var x=e.target.closest("[data-t]");if(e.target===t||x&&x.dataset.t==="0")t.close();else if(x){to(n+ +x.dataset.t);run()}});
 t.addEventListener("keydown",function(e){var s=html.dir==="rtl"?-1:1;if(e.key==="ArrowRight"){to(n+s);run()}if(e.key==="ArrowLeft"){to(n-s);run()}});
 t.addEventListener("close",function(){clearInterval(id);b.focus()})})();

// assistant: matches a question to answers written for this site. No AI service, nothing is stored or sent.
(function(){var box=d.getElementById("ask");if(!box)return;var D=JSON.parse(d.getElementById("askd").textContent),log=box.querySelector(".al"),inp=box.querySelector("input"),fab=d.querySelector(".askb"),last=null;
 function say(t,cls,links){var p=d.createElement("p");p.textContent=t;if(cls)p.className=cls;(links||[]).forEach(function(l){var a=d.createElement("a");a.href=l[0];a.textContent=l[1];p.appendChild(a)});log.appendChild(p);log.scrollTop=log.scrollHeight}
 function norm(s){return s.toLowerCase().replace(/[\u064B-\u0652]/g,"").replace(/[أإآ]/g,"ا")}
 function reply(q){var s=norm(q),best=null,bs=0;if(D.u.some(function(k){return s.indexOf(norm(k))>-1})){say(D.urg,"ur");return}
  D.a.forEach(function(x){var n=0;x.k.forEach(function(k){k=norm(k);if(/^[a-z]/.test(k)?new RegExp("\\b"+k.replace(/[^a-z ]/g,"\\$&")).test(s):s.indexOf(k)>-1)n++});if(n>bs){bs=n;best=x}});
  if(best)say(best.t,"",[[best.h,D.more]]);else say(D.none,"",[[D.wa,D.wal],[D.book,D.bl]])}
 function open(o){box.hidden=!o;fab.hidden=o;if(o){if(!log.children.length)say(D.hi);inp.focus({preventScroll:true});track("assistant_open")}else if(last)last.focus()}
 d.querySelectorAll("[data-ask]").forEach(function(b){b.addEventListener("click",function(){last=b;open(true)})});
 box.querySelector(".ax").addEventListener("click",function(){open(false)});box.addEventListener("keydown",function(e){if(e.key==="Escape")open(false)});
 box.querySelectorAll("[data-q]").forEach(function(b){b.addEventListener("click",function(){say(b.textContent,"me");reply(b.textContent)})});
 box.querySelector("form").addEventListener("submit",function(e){e.preventDefault();var q=inp.value.trim();if(!q)return;inp.value="";say(q,"me");reply(q)})})();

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
