// Skips the logo reveal when the address carries ?nointro.
if(/[?&]nointro/.test(location.search))document.documentElement.className="seen";
