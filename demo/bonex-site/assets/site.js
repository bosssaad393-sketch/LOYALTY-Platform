(function(){
"use strict";
var d=document,html=d.documentElement;
// analytics stub: privacy-conscious events only (no form contents)
window.dataLayer=window.dataLayer||[];
function track(name,extra){var e={event:name,page:location.pathname};if(extra)for(var k in extra)e[k]=extra[k];window.dataLayer.push(e)}
d.addEventListener("click",function(e){var a=e.target.closest("[data-track]");if(a)track(a.getAttribute("data-track"))});

// opening logo film: once per visit, skippable, never under reduced motion
(function(){if(!html.classList.contains("intro-on"))return;var box=d.querySelector(".intro"),v=box&&box.querySelector("video"),done=false;
 function end(){if(done)return;done=true;try{sessionStorage.setItem("bx-intro","1")}catch(e){}html.classList.add("intro-out");setTimeout(function(){html.classList.remove("intro-on","intro-out");if(v)v.pause()},600)}
 if(!v||(navigator.connection&&navigator.connection.saveData)){end();return}
 box.querySelector(".skipi").addEventListener("click",end);d.addEventListener("keydown",function(e){if(e.key==="Escape")end()});
 v.addEventListener("ended",end);v.addEventListener("error",end);var wait=setTimeout(end,3000);v.addEventListener("playing",function(){clearTimeout(wait);setTimeout(end,9000)});
 v.src=v.getAttribute("data-src");var p=v.play();if(p&&p.catch)p.catch(end)})();

// hero film: the still shows first, the film fades in when it can play
(function(){var v=d.querySelector(".hero video[data-src]");if(!v)return;
 if((window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)||(navigator.connection&&navigator.connection.saveData))return;
 function start(){v.src=v.getAttribute("data-src");v.addEventListener("playing",function(){v.classList.add("on")},{once:true});var p=v.play();if(p&&p.catch)p.catch(function(){})}
 if(d.readyState==="complete")start();else window.addEventListener("load",start);
 new IntersectionObserver(function(es){es.forEach(function(en){if(!v.src)return;if(en.isIntersecting){var p=v.play();if(p&&p.catch)p.catch(function(){})}else v.pause()})}).observe(v)})();

// section tabs: mark the section on screen
(function(){var bar=d.querySelector(".stabs"),ls=bar?[].slice.call(bar.querySelectorAll("a")):[];if(!ls.length)return;
 var secs=ls.map(function(a){return d.getElementById(a.hash.slice(1))}),cur=-1,tk=false,box=bar.firstElementChild;
 function pick(){tk=false;var y=window.innerHeight*.38,i=-1;secs.forEach(function(s,k){if(s&&s.getBoundingClientRect().top<=y)i=k});if(i===cur)return;cur=i;
  ls.forEach(function(a,k){a.classList.toggle("on",k===i);if(k===i)a.setAttribute("aria-current","true");else a.removeAttribute("aria-current")});
  if(i>-1&&box.scrollWidth>box.clientWidth){var b=ls[i].getBoundingClientRect(),c=box.getBoundingClientRect();box.scrollBy({left:b.left+b.width/2-c.left-c.width/2,behavior:"smooth"})}}
 window.addEventListener("scroll",function(){if(!tk){tk=true;requestAnimationFrame(pick)}},{passive:true});pick()})();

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
 var sel=function(id,focus){tabs.forEach(function(t){var on=t.dataset.region===id;t.setAttribute("aria-selected",on);t.tabIndex=on?0:-1;if(on&&focus)t.focus();d.getElementById(t.getAttribute("aria-controls")).hidden=!on});track("finder_select",{region:id})};
 tabs.forEach(function(t,i){t.addEventListener("click",function(){sel(t.dataset.region)});
  t.addEventListener("keydown",function(e){var k=e.key,n=null,rtl=html.dir==="rtl";if(k==="ArrowRight")n=rtl?i-1:i+1;if(k==="ArrowLeft")n=rtl?i+1:i-1;if(k==="Home")n=0;if(k==="End")n=tabs.length-1;
   if(n!==null){e.preventDefault();n=(n+tabs.length)%tabs.length;sel(tabs[n].dataset.region,true)}})});
 d.querySelectorAll("[data-go]").forEach(function(a){a.addEventListener("click",function(){sel(a.dataset.go)})})}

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
