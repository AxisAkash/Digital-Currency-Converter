/******** config ********/
const APP_NAME = "Digital Currency Converter";
const API1 = "https://api.exchangerate.host";   // primary
const API2 = "https://api.frankfurter.app";     // secondary
const API3 = "https://open.er-api.com/v6";      // tertiary
const STORAGE_KEY = "conv_history_v6";
const CACHE_KEY = "conv_rate_cache_v6";
const REFRESH_MS = 60_000;

/* Mini-ticker config */
const TICKER_PAIRS = [
  ["USD","BDT"], ["USD","EUR"], ["EUR","USD"],
  ["USD","INR"], ["USD","AED"], ["GBP","USD"],
  ["USD","JPY"], ["AUD","USD"], ["USD","SGD"]
];
const TICKER_INTERVAL_MS = 20000;

/******** elements ********/
const fromSel = document.getElementById("fromSelect");
const toSel   = document.getElementById("toSelect");
const fromFlag= document.getElementById("fromFlag");
const toFlag  = document.getElementById("toFlag");
const swapBtn = document.getElementById("swapBtn");
const amountEl= document.getElementById("amount");
const convertBtn=document.getElementById("convertBtn");
const answerEl = document.getElementById("answer");
const rateValue= document.getElementById("rateValue");
const rateTrend= document.getElementById("rateTrend");
const historyEl= document.getElementById("history");
const toastEl  = document.getElementById("toast");
const tickerList   = document.getElementById("tickerList");
const refreshTickerBtn = document.getElementById("refreshTicker");
const downloadBtn  = document.getElementById("downloadCsv");
const installButton= document.getElementById("installApp");

/******** state ********/
let lastRate = null;
let refreshTimer = null;
let symbols = [];
let tickerPrev = {};
let tickerTimer = null;

/******** flags ********/
const SPECIAL_FLAGS = { EUR:"eu", USD:"us", GBP:"gb", AUD:"au", CAD:"ca", CHF:"ch", CNY:"cn", JPY:"jp", INR:"in", BDT:"bd", SGD:"sg", AED:"ae", SAR:"sa", PKR:"pk", THB:"th", MYR:"my", IDR:"id", NGN:"ng", BRL:"br", ZAR:"za", TRY:"tr", SEK:"se", NOK:"no", DKK:"dk", PLN:"pl", HUF:"hu", CZK:"cz", RON:"ro", PHP:"ph", KRW:"kr", HKD:"hk", TWD:"tw", RUB:"ru", MXN:"mx", ILS:"il", LKR:"lk", NPR:"np", BHD:"bh", QAR:"qa", KWD:"kw", OMR:"om", VND:"vn" };
const flagURL = c => `https://flagcdn.com/${(SPECIAL_FLAGS[c]||c.slice(0,2)).toLowerCase()}.svg`;

/******** utils ********/
const fmt = n => n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const showToast = (m,ms=2400)=>{ toastEl.textContent=m; toastEl.hidden=false; setTimeout(()=>toastEl.hidden=true,ms); };
function option(code,name){ const o=document.createElement("option"); o.value=code; o.textContent=`${code} — ${name}`; return o; }
async function fetchJSON(url, timeout=9000){
  const ctl = new AbortController(); const t=setTimeout(()=>ctl.abort(), timeout);
  try{ const r = await fetch(url,{signal:ctl.signal}); return await r.json(); }
  finally{ clearTimeout(t); }
}

/******** symbols ********/
const STATIC_SYMBOLS = [
  "USD,US Dollar","EUR,Euro","GBP,Pound Sterling","BDT,Bangladeshi Taka","INR,Indian Rupee","JPY,Japanese Yen",
  "AUD,Australian Dollar","CAD,Canadian Dollar","CHF,Swiss Franc","CNY,Chinese Yuan","SGD,Singapore Dollar",
  "AED,UAE Dirham","SAR,Saudi Riyal","MYR,Malaysian Ringgit","THB,Thai Baht","IDR,Indonesian Rupiah",
  "PKR,Pakistani Rupee","NPR,Nepalese Rupee","LKR,Sri Lankan Rupee","HKD,Hong Kong Dollar","TWD,New Taiwan Dollar",
  "KRW,South Korean Won","BRL,Brazilian Real","MXN,Mexican Peso","ZAR,South African Rand","TRY,Turkish Lira",
  "SEK,Swedish Krona","NOK,Norwegian Krone","DKK,Danish Krone","PLN,Polish Zloty","CZK,Czech Koruna",
  "RON,Romanian Leu","HUF,Hungarian Forint","PHP,Philippine Peso","ILS,Israeli New Shekel",
  "QAR,Qatari Riyal","BHD,Bahraini Dinar","KWD,Kuwaiti Dinar","OMR,Omani Rial","VND,Vietnamese Dong","RUB,Russian Ruble"
].map(s=>{const [code,name]=s.split(",");return {code,name};});

function populateFromList(list){
  symbols = list.slice().sort((a,b)=>a.code.localeCompare(b.code));
  fromSel.innerHTML=""; toSel.innerHTML="";
  const f1=document.createDocumentFragment(), f2=document.createDocumentFragment();
  for(const it of symbols){ f1.appendChild(option(it.code,it.name)); f2.appendChild(option(it.code,it.name)); }
  fromSel.appendChild(f1); toSel.appendChild(f2);
  if (!fromSel.value) fromSel.value="USD";
  if (!toSel.value) toSel.value="BDT";
  updateFlags();
}

async function upgradeSymbols(){
  try{
    const d = await fetchJSON(`${API1}/symbols`);
    const s = d.symbols || {};
    const live = Object.keys(s).map(k=>({code:k,name:s[k].description}));
    if (live.length) populateFromList(live);
  }catch{
    try{
      const d2 = await fetchJSON(`${API3}/codes`);
      const list = (d2 && d2.supported_codes)||[];
      if (list.length) populateFromList(list.map(([c,n])=>({code:c,name:n})));
    }catch{}
  }
}

function updateFlags(){
  fromFlag.src = flagURL(fromSel.value || "US");
  toFlag.src   = flagURL(toSel.value   || "BD");
}

/******** rates ********/
async function getRate(from,to){
  try{
    const d = await fetchJSON(`${API1}/convert?from=${from}&to=${to}&amount=1`);
    const r = d?.info?.rate;
    if (typeof r === "number") return r;
  }catch{}
  try{
    const d = await fetchJSON(`${API2}/latest?from=${from}&to=${to}`);
    const r = d?.rates?.[to];
    if (typeof r === "number") return r;
  }catch{}
  try{
    const d = await fetchJSON(`${API3}/latest/${from}`);
    const r = d?.rates?.[to];
    if (typeof r === "number") return r;
  }catch{}
  const cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
  const key = `${from}_${to}`;
  if (typeof cache[key] === "number"){ showToast("Using cached rate (offline)"); return cache[key]; }
  throw new Error("rate_unavailable");
}

/******** convert ********/
async function convert(){
  const from = fromSel.value, to = toSel.value;
  const amount = Number.parseFloat(amountEl.value);
  if (!Number.isFinite(amount) || amount<=0){
    answerEl.textContent="0.00"; rateValue.textContent="—"; rateTrend.textContent=""; return;
  }
  convertBtn.disabled = true;
  try{
    const rate = await getRate(from,to);
    const result = amount * rate;
    answerEl.textContent = fmt(result);
    rateValue.textContent = `1 ${from} = ${rate.toFixed(4)} ${to}`;
    if (lastRate!=null){
      if (rate>lastRate){ rateTrend.textContent="▲"; rateTrend.style.color="#89f7ff"; }
      else if (rate<lastRate){ rateTrend.textContent="▼"; rateTrend.style.color="#ffb3b3"; }
      else { rateTrend.textContent="•"; rateTrend.style.color="#a6c2d5"; }
    }
    lastRate = rate;
    const cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
    cache[`${from}_${to}`] = rate;
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    saveHistory({from,to,amount,result});
  }catch(e){
    answerEl.textContent="0.00"; rateValue.textContent="—"; rateTrend.textContent="";
    showToast("Live rates unavailable");
  }finally{
    convertBtn.disabled = false;
  }
}

/******** history ********/
function saveHistory(entry){
  const arr = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  arr.unshift(entry); localStorage.setItem(STORAGE_KEY, JSON.stringify(arr.slice(0,8)));
  renderHistory();
}
function renderHistory(){
  const arr = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  historyEl.innerHTML = "";
  for(const it of arr){
    const div = document.createElement("div"); div.className="hist-chip";
    div.innerHTML = `
      <span class="hist-left"><img class="hist-flag" src="${flagURL(it.from)}" alt="">${it.from} <strong>${fmt(it.amount)}</strong></span>
      <span class="hist-left"><img class="hist-flag" src="${flagURL(it.to)}"   alt="">${it.to}   <strong>${fmt(it.result)}</strong></span>`;
    historyEl.appendChild(div);
  }
}
function downloadHistoryCSV(){
  const rows = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); if (!rows.length) return;
  const header = ["date","from","to","amount","result"]; const lines = [header.join(",")];
  const now = new Date();
  for (const r of rows){ lines.push([now.toISOString().slice(0,19), r.from, r.to, r.amount, r.result].join(",")); }
  const blob = new Blob([lines.join("\n")], {type:"text/csv;charset=utf-8"});
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href=url; a.download=`digital-currency-converter-history.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
}

/******** mini-ticker ********/
function tickerKey(a,b){ return `${a}_${b}`; }
function renderTickerRow(pair, rate, prev){
  const [a,b] = pair; const row = document.createElement("div"); row.className = "trow";
  const dir = (prev != null) ? (rate > prev ? "up" : rate < prev ? "down" : "") : "";
  if (dir === "up") row.classList.add("pulse-up"); if (dir === "down") row.classList.add("pulse-down");
  row.innerHTML = `
    <div class="tpair">
      <img src="${flagURL(a)}" alt="" class="hist-flag"><strong>${a}</strong><span>→</span>
      <img src="${flagURL(b)}" alt="" class="hist-flag"><strong>${b}</strong>
    </div>
    <div class="tnum">${Number(rate).toFixed(4)}</div>
    <div class="tchg ${dir}">${dir === "up" ? "▲" : dir === "down" ? "▼" : "•"}</div>`;
  return row;
}
async function updateTickerOnce(){
  const frag = document.createDocumentFragment();
  for (const [a,b] of TICKER_PAIRS){
    try{
      const rate = await getRate(a,b);
      const key = tickerKey(a,b); const prev = tickerPrev[key] ?? null; tickerPrev[key] = rate;
      frag.appendChild(renderTickerRow([a,b], rate, prev));
    }catch{
      const row = document.createElement("div"); row.className = "trow";
      row.innerHTML = `
        <div class="tpair">
          <img src="${flagURL(a)}" alt="" class="hist-flag"><strong>${a}</strong>
          <span>→</span>
          <img src="${flagURL(b)}" alt="" class="hist-flag"><strong>${b}</strong>
        </div>
        <div class="tnum">—</div><div class="tchg">•</div>`;
      frag.appendChild(row);
    }
  }
  tickerList.innerHTML = ""; tickerList.appendChild(frag);
}
function startTicker(){ clearInterval(tickerTimer); updateTickerOnce(); tickerTimer = setInterval(updateTickerOnce, TICKER_INTERVAL_MS); }

/******** auto refresh ********/
function autoRefresh(){ clearInterval(refreshTimer); refreshTimer=setInterval(convert, REFRESH_MS); }

/******** PWA ********/
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./service-worker.js');
}
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; });
installButton.addEventListener('click', async () => {
  if (deferredPrompt) {
    deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null;
  } else {
    showToast('Tip: Open on HTTPS or localhost to install.');
  }
});
window.addEventListener('appinstalled', () => showToast('App installed'));

/******** events ********/
fromSel.addEventListener("change", ()=>{ updateFlags(); convert(); });
toSel  .addEventListener("change", ()=>{ updateFlags(); convert(); });
swapBtn.addEventListener("click", ()=>{ const a=fromSel.value; fromSel.value=toSel.value; toSel.value=a; updateFlags(); convert(); });
convertBtn.addEventListener("click", convert);
amountEl.addEventListener("keydown", e=>{ if(e.key==="Enter") convert(); });
refreshTickerBtn?.addEventListener("click", updateTickerOnce);
downloadBtn?.addEventListener("click", downloadHistoryCSV);

/******** init ********/
populateFromList(STATIC_SYMBOLS);   // guaranteed base list
upgradeSymbols();                   // try to expand to all supported symbols
fromSel.value="USD"; toSel.value="BDT"; updateFlags();
renderHistory(); convert(); autoRefresh(); startTicker();
