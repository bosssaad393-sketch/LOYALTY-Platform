// Runs before the page paints: marks that scripts work, and shows the logo reveal only once per visit.
(function(){var r=document.documentElement,s=location.search;r.className+=" js";
try{if(/[?&]nointro/.test(s)||(sessionStorage.getItem("orbyn-seen")&&!/[?&]intro\b/.test(s)))r.className+=" seen";sessionStorage.setItem("orbyn-seen","1");}catch(e){r.className+=" seen";}
var m=s.match(/[?&]from=([a-z]+)/);try{if(m)sessionStorage.setItem("orbyn-from",m[1]);}catch(e){}})();
