/* BONEX motion layer: page curtain, smooth scroll, reveals, parallax. Off under reduced motion. */
(function(){
"use strict";
var d=document,html=d.documentElement,W=window;
W.BXM=1;
var reduce=W.matchMedia&&W.matchMedia("(prefers-reduced-motion: reduce)").matches;
var curtain=d.querySelector(".curtain"),clabel=curtain&&curtain.querySelector(".clabel");
function store(k,v){try{v==null?sessionStorage.removeItem(k):sessionStorage.setItem(k,v)}catch(e){}}
function read(k){try{return sessionStorage.getItem(k)}catch(e){return null}}
if(reduce){html.classList.remove("mo","bx-enter","intro-on");store("bx-t",null);return}

/* ---------- arrival: curtain lifts away ---------- */
var arriving=html.classList.contains("bx-enter");
if(arriving&&clabel)clabel.textContent=read("bx-t")||"";
store("bx-t",null);
function lift(){if(html.classList.contains("intro-on")){intro();return}if(!arriving){html.classList.add("ready");return}
 requestAnimationFrame(function(){requestAnimationFrame(function(){html.classList.add("bx-entering");html.classList.remove("bx-enter");
  setTimeout(function(){html.classList.add("ready")},250);
  setTimeout(function(){html.classList.remove("bx-entering")},900)})})}

/* ---------- logo intro film (home, once per visit) ---------- */
function intro(){var box=d.querySelector(".intro"),v=box&&box.querySelector("video"),done=false;
 if(!v){html.classList.remove("intro-on");html.classList.add("ready");return}
 if(lenis)lenis.stop();
 function end(){if(done)return;done=true;store("bx-intro","1");html.classList.add("intro-out");
  setTimeout(function(){html.classList.add("ready")},350);
  setTimeout(function(){html.classList.remove("intro-on","intro-out");if(lenis)lenis.start()},1300)}
 v.addEventListener("ended",function(){setTimeout(end,250)});v.addEventListener("error",end);
 box.querySelector(".skipi").addEventListener("click",end);
 d.addEventListener("keydown",function k(e){if(e.key==="Escape"){end();d.removeEventListener("keydown",k)}});
 var p=v.play();if(p&&p.catch)p.catch(end);setTimeout(end,7000)}

/* ---------- leaving: curtain rises with the next page's name ---------- */
function internal(a,e){if(!a||e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return false;
 if(a.target&&a.target!=="_self")return false;if(a.hasAttribute("download"))return false;
 var h=a.getAttribute("href");if(!h||h.charAt(0)==="#"||/^(tel|mailto|https?:\/\/(?!$))/i.test(h)&&a.host!==location.host)return false;
 if(a.host!==location.host||a.protocol!==location.protocol)return false;
 if(a.pathname===location.pathname&&a.search===location.search)return false;return true}
d.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!internal(a,e))return;
 e.preventDefault();var label=(a.getAttribute("data-label")||a.textContent||"").replace(/\s+/g," ").trim();if(label.length>34)label="";
 if(a.closest(".logo"))label=html.lang==="ar"?"الرئيسية":"Home";
 if(clabel)clabel.textContent=label;store("bx-t",label||" ");
 html.classList.add("bx-leave");var go=function(){location.href=a.href};setTimeout(go,560)});
W.addEventListener("pageshow",function(e){if(e.persisted){html.classList.remove("bx-leave","bx-enter","bx-entering");html.classList.add("ready")}});

/* ---------- smooth scroll ---------- */
var lenis=null;
if(W.Lenis&&!("ontouchstart" in W&&W.innerWidth<900)){
 lenis=new W.Lenis({lerp:0.09,wheelMultiplier:0.95,anchors:{offset:-90},autoRaf:true});
 var mnav=d.getElementById("mnav");
 if(mnav)new MutationObserver(function(){mnav.classList.contains("open")?lenis.stop():lenis.start()}).observe(mnav,{attributes:true,attributeFilter:["class"]});
}

/* ---------- word-by-word heading reveal ---------- */
function split(el){if(el.dataset.split)return;el.dataset.split="1";var i=0;
 [].slice.call(el.childNodes).forEach(function(n){
  if(n.nodeType===3){var frag=d.createDocumentFragment();n.textContent.split(/(\s+)/).forEach(function(w){
    if(!w)return;if(/^\s+$/.test(w)){frag.appendChild(d.createTextNode(w));return}
    var o=d.createElement("span");o.className="w";var s=d.createElement("span");s.textContent=w;s.style.setProperty("--wi",i++);o.appendChild(s);frag.appendChild(o)});
   el.replaceChild(frag,n)}});
 el.classList.add("wsplit")}
[].slice.call(d.querySelectorAll(".phead h1, .h2, .cta h2")).forEach(split);

/* ---------- reveal on scroll ---------- */
var sel=".hero .eyebrow,.hero .lead,.hero .btns,.facts li,.ed-txt>*,.fed figure,.quotes,.qctl,.bm-intro>*,.bmap .figure,.bm-panels,.fsteps,.phead .crumbs,.phead p,.head .eyebrow,.head .lead,.head .link,.ccard,.ecard,.sp-row,.sp-stage,.dcard,.steps li,.revs li,.faq details,.rcard,.fgrid figure,.visit .img,.prose>*,.titem,.box,.klist>div,.map,.profile,.vals li,.cta .btns,.ftr .grid>div,.wsplit";
var els=[].slice.call(d.querySelectorAll(sel)).filter(function(el){return !el.closest(".hs-track")});
var hsT=d.querySelector(".hs-track");if(hsT)els.push(hsT);
els.forEach(function(el){el.classList.add("rv");
 if(el.matches(".fed figure,.visit .img,.ecard,.dcard,.ccard"))el.classList.add("rvi");
 var p=el.parentNode,sib=[].filter.call(p.children,function(c){return c.classList.contains("rv")}),k=sib.indexOf(el);
 el.style.setProperty("--d",Math.min(k,6)*80+"ms")});
/* clipped wipes have no visible area yet, so watch their parent box instead */
var io=new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting){var t=en.target;(t._rv||[t]).forEach(function(x){x.classList.add("in")});io.unobserve(t)}})},{rootMargin:"0px 0px -8% 0px",threshold:0.05});
els.forEach(function(el){if(el.classList.contains("rvi")){var w=el.parentNode;(w._rv=w._rv||[]).push(el);if(w._rv.length===1)io.observe(w)}else io.observe(el)});

/* ---------- parallax + header hide ---------- */
var hero=d.querySelector(".hero-img"),par=[].slice.call(d.querySelectorAll(".visit .img img,.fed figure img,.feature-img img,.titem .img img,.profile .img img")),hdr=d.querySelector(".hdr"),lastY=0,ticking=false;
var heroSec=d.querySelector(".hero"),heroTxt=heroSec&&heroSec.querySelector(".txt"),rtl=html.dir==="rtl";
var hs=d.querySelector("[data-hscroll]"),hsTrack=hs&&hs.querySelector(".hs-track"),hsOn=false,hsDist=0;
function hsSize(){if(!hs)return;hsOn=W.innerWidth>1000;hs.classList.toggle("on",hsOn);
 if(!hsOn){hs.style.height="";hsTrack.style.transform="";return}
 hsDist=Math.max(0,hsTrack.scrollWidth-hsTrack.parentNode.clientWidth);hs.style.height=(W.innerHeight+hsDist)+"px"}
hsSize();W.addEventListener("resize",function(){hsSize();onScroll()});W.addEventListener("load",hsSize);
var ST=W.gsap&&W.ScrollTrigger?W.ScrollTrigger:null;
var prog=d.querySelector(".prog i"),edImg=d.querySelector(".ed-img"),edPic=edImg&&edImg.querySelector("img"),cols=[].slice.call(d.querySelectorAll(".cgrid>li")),colSp=[0,0,0,0];
var scrubs=[].slice.call(d.querySelectorAll("[data-scrub]")).map(function(el){var words=el.textContent.trim().split(/\s+/);el.setAttribute("aria-label",el.textContent.trim());el.textContent="";
 var w=words.map(function(t,i){var sp=d.createElement("span");sp.textContent=t;sp.setAttribute("aria-hidden","true");sp.style.opacity=".14";el.appendChild(sp);if(i<words.length-1)el.appendChild(d.createTextNode(" "));return sp});return{el:el,w:w,o:[]}});
/* anatomy figure draws itself */
[].slice.call(d.querySelectorAll(".anat path,.anat rect,.anat circle,.anat line,.anat ellipse,.anat polyline")).forEach(function(n,i){n.setAttribute("pathLength","1");n.style.setProperty("--di",i)});
/* cursor: a small dot that opens into a ring with a label over cards */
(function(){var c=d.querySelector(".cur");if(!c||!W.matchMedia("(hover:hover) and (pointer:fine)").matches)return;html.classList.add("has-cur");
 var x=-100,y=-100,cx=-100,cy=-100,run=false;
 function step(){cx+=(x-cx)*0.22;cy+=(y-cy)*0.22;c.style.transform="translate3d("+cx.toFixed(1)+"px,"+cy.toFixed(1)+"px,0)";if(Math.abs(x-cx)+Math.abs(y-cy)>0.3)requestAnimationFrame(step);else run=false}
 W.addEventListener("pointermove",function(e){x=e.clientX;y=e.clientY;if(!run){run=true;requestAnimationFrame(step)}
  var t=e.target.closest&&e.target.closest(".ccard,.dcard .img,.sp-row,.ecard,.rcard,a,button,summary,label,input,select,textarea");
  c.classList.toggle("big",!!t&&t.matches(".ccard,.sp-row,.ecard,.rcard"));c.classList.toggle("lnk",!!t&&!t.matches(".ccard,.sp-row,.ecard,.rcard"))},{passive:true});
 d.addEventListener("pointerleave",function(){c.classList.add("off")});d.addEventListener("pointerenter",function(){c.classList.remove("off")})})();
var tls=[].slice.call(d.querySelectorAll("[data-timeline] .tl")).map(function(el){return{el:el,bar:el.querySelector(".tl-track i"),items:[].slice.call(el.querySelectorAll(".steps li"))}});
/* magnetic CTAs (fine pointers only) */
if(W.matchMedia("(hover:hover) and (pointer:fine)").matches){[].slice.call(d.querySelectorAll(".mag")).forEach(function(b){
 b.addEventListener("pointermove",function(e){var r=b.getBoundingClientRect(),x=(e.clientX-r.left-r.width/2)/r.width,y=(e.clientY-r.top-r.height/2)/r.height;b.style.transform="translate3d("+(x*10).toFixed(1)+"px,"+(y*8).toFixed(1)+"px,0)"});
 b.addEventListener("pointerleave",function(){b.style.transform=""})})}
var marqs=[].slice.call(d.querySelectorAll(".marq .mt"));
function frame(){ticking=false;var y=W.scrollY,vh=W.innerHeight;
 if(heroSec&&y<vh*1.2){var q=Math.min(1,y/vh);heroSec.style.clipPath="inset(0 "+(q*7).toFixed(2)+"% "+(q*12).toFixed(2)+"% "+(q*7).toFixed(2)+"%)";
  if(heroTxt){heroTxt.style.transform="translate3d(0,"+(-y*0.18).toFixed(1)+"px,0)";heroTxt.style.opacity=(1-q*1.1).toFixed(3)}}
 if(hsOn){var r=hs.getBoundingClientRect(),pr=Math.min(1,Math.max(0,-r.top/hsDist||0));hsTrack.style.transform="translate3d("+((rtl?1:-1)*pr*hsDist).toFixed(1)+"px,0,0)"}
 marqs.forEach(function(m,i){var r=m.parentNode.getBoundingClientRect();if(r.bottom<0||r.top>vh)return;var w=m.scrollWidth/6;var x=((y*0.35)%w);m.style.transform="translate3d("+((rtl?1:-1)*x).toFixed(1)+"px,0,0)"});
 if(hero&&y<vh*1.3)hero.style.transform="translate3d(0,"+(y*0.28).toFixed(1)+"px,0) scale(1.06)"+(html.dir==="rtl"?" scaleX(-1)":"");
 par.forEach(function(img){var r=img.parentNode.getBoundingClientRect();if(r.bottom<0||r.top>vh)return;
  var t=((r.top+r.height/2)-vh/2)/vh;img.style.transform="translate3d(0,"+(t*-40).toFixed(1)+"px,0) scale(1.12)"});
 if(prog)prog.style.transform="scaleX("+Math.min(1,y/Math.max(1,d.documentElement.scrollHeight-vh)).toFixed(4)+")";
 if(!ST)scrubs.forEach(function(s){var r=s.el.getBoundingClientRect();if(r.bottom<-200||r.top>vh+200)return;
  var p=Math.min(1,Math.max(0,(vh*0.82-r.top)/(r.height+vh*0.4))),n=s.w.length,f=p*(n+3);
  for(var i=0;i<n;i++){var o=Math.min(1,Math.max(0,f-i));if(o!==s.o[i]){s.o[i]=o;s.w[i].style.opacity=(0.14+o*0.86).toFixed(3)}}});
 if(edImg){var er=edImg.getBoundingClientRect();if(er.bottom>0&&er.top<vh){var ep=Math.min(1,Math.max(0,(vh-er.top)/(vh*0.85))),inv=1-ep;
  edImg.style.clipPath="inset("+(inv*16).toFixed(2)+"% "+(inv*(rtl?0:22)).toFixed(2)+"% "+(inv*16).toFixed(2)+"% "+(inv*(rtl?22:0)).toFixed(2)+"%)";
  if(edPic)edPic.style.transform="scale("+(1.28-ep*0.28).toFixed(3)+")"}}
 if(cols.length&&W.innerWidth>760){var gr=cols[0].parentNode.getBoundingClientRect();if(gr.bottom>-100&&gr.top<vh+100){var gp=((gr.top+gr.height/2)-vh/2)/vh;
  cols.forEach(function(li,i){li.style.transform="translate3d(0,"+(gp*colSp[i%4]).toFixed(1)+"px,0)"})}}
 tls.forEach(function(t){var r=t.el.getBoundingClientRect();if(r.bottom<-vh||r.top>vh*2)return;var line=vh*0.62;
  var p=Math.min(1,Math.max(0,(line-r.top)/r.height));t.bar.style.transform="scaleY("+p.toFixed(3)+")";
  t.items.forEach(function(li){var on=li.getBoundingClientRect().top+30<line;if(on!==li._on){li._on=on;li.classList.toggle("on",on)}})});
 if(hdr&&!d.body.style.overflow){var down=y>lastY&&y>220;hdr.classList.toggle("hide",down)}lastY=y}
function onScroll(){if(!ticking){ticking=true;requestAnimationFrame(frame)}}
if(lenis)lenis.on("scroll",onScroll);else W.addEventListener("scroll",onScroll,{passive:true});
/* ---------- GSAP ScrollTrigger: pinned, scrubbed scenes ---------- */
var phone=W.innerWidth<=900;if(phone){html.classList.add("phone");scrubs.forEach(function(s){[].slice.call(s.w).forEach(function(w){w.style.opacity=1})})}
if(ST&&!phone){var g=W.gsap;g.registerPlugin(ST);if(lenis)lenis.on("scroll",ST.update);
 scrubs.forEach(function(s){var sec=s.el.closest(".state")||s.el;
  g.fromTo(s.w,{opacity:0.14},{opacity:1,ease:"none",stagger:0.12,scrollTrigger:{trigger:sec,start:"top top",end:"+=110%",pin:true,scrub:0.4,anticipatePin:1}})});
 var z=d.querySelector("[data-zoom]");
 if(z){var zi=z.querySelector(".zoom-img"),zp=zi.querySelector("img"),zc=z.querySelector(".zoom-cap"),small=W.innerWidth<760;
  var tl=g.timeline({scrollTrigger:{trigger:z,start:"top top",end:"+=130%",pin:true,scrub:0.5,anticipatePin:1}});
  tl.fromTo(zi,{clipPath:small?"inset(26% 14% 26% 14%)":"inset(22% 32% 22% 32%)"},{clipPath:"inset(0% 0% 0% 0%)",ease:"none",duration:1},0)
    .fromTo(zp,{scale:1.35},{scale:1,ease:"none",duration:1},0)
    .fromTo(zc,{opacity:0,y:60},{opacity:1,y:0,ease:"none",duration:0.35},0.72)}
 var ch=d.querySelector(".cta h2");
 if(ch)g.fromTo(ch,{scale:0.82,transformOrigin:rtl?"100% 50%":"0% 50%"},{scale:1,ease:"none",scrollTrigger:{trigger:ch,start:"top 95%",end:"top 45%",scrub:0.5}});
 W.addEventListener("load",function(){ST.refresh()});if(d.fonts&&d.fonts.ready)d.fonts.ready.then(function(){ST.refresh()})}
frame();
lift();
})();
