const DATA = {
  national: "data/national.json",
  departments: "data/departments.json",
  agencies: "data/agencies.json",
  expenses: "data/expenses.json",
  coverage: "data/coverage.json",
  meta: "data/meta.json"
};
const GRAIN = "program_operunit_fund_expense_object";
const DEFAULT_SCOPE = "existing_gaa_extract_scope";
const DEFAULT_QUALITY = "reconciled_to_existing_extract";
const $ = id => document.getElementById(id);
const state = {
  national:null, departments:null, agencies:null, expenses:null, coverage:null, meta:null,
  year:2026, department:"", query:"", visibleCount:25, expenseVisibleCount:10, coverageVisibleCount:9
};
const money = n => new Intl.NumberFormat("en-PH",{style:"currency",currency:"PHP",maximumFractionDigits:0}).format(n);
const shortMoney = n => {
  if (Math.abs(n)>=1e12) return "₱"+(n/1e12).toFixed(2)+"T";
  if (Math.abs(n)>=1e9) return "₱"+(n/1e9).toFixed(2)+"B";
  if (Math.abs(n)>=1e6) return "₱"+(n/1e6).toFixed(1)+"M";
  return money(n);
};
function escapeHTML(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function showMissing(id,error){
  const el=$(id); if(!el)return;
  el.textContent=`DATA UNAVAILABLE — ${error.message}. Generate the local data slices with python3 build_kaban_data.py, then reload.`;
  el.classList.add("error");
}
async function load(path){
  const response=await fetch(path,{cache:"no-store"});
  if(!response.ok)throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}
function friendlyStatus(code){
  const labels={
    reconciled_to_existing_extract:"Matched to prior extract",
    source_normalized_pending_pdf_reconciliation:"Normalized, awaiting PDF check",
    vision_control_reconciled_pending_review:"OCR-checked, pending review",
    existing_gaa_extract_scope:"Scoped GAA extract"
  };
  return labels[code]||String(code||"Status not supplied").replaceAll("_"," ");
}
function auditTag(code){
  const raw=escapeHTML(code||"status_not_supplied");
  return `<span class="data-tag" tabindex="0" title="Source code: ${raw}">${escapeHTML(friendlyStatus(code))}<span class="audit-code">${raw}</span></span>`;
}
async function init(){
  const entries=Object.entries(DATA);
  const results=await Promise.allSettled(entries.map(([,path])=>load(path)));
  const errors={};
  results.forEach((result,index)=>{
    const key=entries[index][0];
    if(result.status==="fulfilled")state[key]=result.value;
    else errors[key]=result.reason?.message||"file unavailable";
  });
  const loadedCount=results.filter(result=>result.status==="fulfilled").length;
  const datasetStatus=$("dataset-status");
  if(datasetStatus){
    datasetStatus.textContent=loadedCount===entries.length
      ? `ALL ${loadedCount}/${entries.length} DATA FILES AVAILABLE`
      : `PARTIAL · ${loadedCount}/${entries.length} DATA FILES AVAILABLE`;
    datasetStatus.classList.toggle("partial",loadedCount!==entries.length);
    datasetStatus.title=loadedCount===entries.length
      ? "All configured JSON data files loaded successfully."
      : `Unavailable: ${Object.keys(errors).join(", ")}`;
  }
  if(state.national)renderNational();
  else showMissing("national-status",new Error(errors.national||"national data file missing"));
  if(state.agencies&&state.expenses){
    populateControls();
    renderLedger();
  }else{
    const message=[errors.agencies,errors.expenses].filter(Boolean).join("; ")||"agency or expense data missing";
    showMissing("agency-status",new Error(message));
    showMissing("expense-status",new Error(message));
    $("agency-rows").innerHTML='<tr><td colspan="4" class="empty">Institution data unavailable. No substitute values are displayed.</td></tr>';
    $("expense-chart").innerHTML='<div class="empty">Expense data unavailable. No substitute values are displayed.</div>';
  }
  if(state.coverage)renderCoverage();
  else showMissing("coverage-grid",new Error(errors.coverage||"coverage data file missing"));
}
function renderNational(){
  const rows=(state.national.national||[]).filter(x=>x.total_php!==null&&x.total_php!==undefined&&x.total_php!==""&&Number.isFinite(Number(x.total_php))).sort((a,b)=>a.year-b.year);
  const latest=rows.filter(x=>x.year<=2026).at(-1);
  $("national-latest").textContent=latest?shortMoney(Number(latest.total_php)):"Not reported";
  $("national-status").textContent=rows.length?`${rows.length} reported annual totals · null and missing years omitted.`:"No verified national totals are available in this source.";
  const max=Math.max(1,...rows.map(x=>Number(x.total_php)));
  $("national-chart").innerHTML=rows.length?rows.map(x=>{
    const amount=Number(x.total_php),width=Math.max(0,amount/max*100);
    return `<div class="national-row" title="FY${x.year}: ${money(amount)}"><span class="national-year">FY${x.year}</span><div class="national-track"><div class="national-fill" style="width:${width}%"></div></div><span class="national-value">${shortMoney(amount)}</span></div>`;
  }).join(""):'<div class="empty">No non-null national totals are available in this source series.</div>';
  $("national-note").textContent=latest?`Latest non-null source total: FY${latest.year}. ${latest.note||""}`:"The source series contains no non-null national total.";
}
function populateControls(){
  const years=[...new Set(state.agencies.rows.map(x=>Number(x.fy)).filter(Number.isFinite))].sort((a,b)=>b-a);
  $("year-select").innerHTML=years.map(y=>`<option value="${y}" ${y===2026?"selected":""}>FY${y}</option>`).join("");
  if(!years.includes(2026)&&years.length)state.year=years[0];
  $("year-select").value=String(state.year);
  const departments=[...new Set(state.agencies.rows.map(x=>x.department).filter(Boolean))].sort();
  $("department-select").innerHTML='<option value="">All departments</option>'+departments.map(d=>`<option value="${escapeHTML(d)}">${escapeHTML(d)}</option>`).join("");
  $("year-select").addEventListener("change",e=>{state.year=Number(e.target.value);resetPages();renderLedger();});
  $("department-select").addEventListener("change",e=>{state.department=e.target.value;resetPages();renderLedger();});
  $("agency-search").addEventListener("input",e=>{state.query=e.target.value.trim().toLowerCase();state.visibleCount=25;renderAgencyRows();});
  $("load-more").addEventListener("click",()=>{state.visibleCount+=25;renderAgencyRows();});
  $("expense-load-more").addEventListener("click",()=>{state.expenseVisibleCount+=10;renderExpenseRows();});
  $("coverage-load-more").addEventListener("click",()=>{state.coverageVisibleCount+=9;renderCoverage();});
}
function resetPages(){state.visibleCount=25;state.expenseVisibleCount=10;state.coverageVisibleCount=9;}
function selectedRows(){
  return state.agencies.rows.filter(x=>
    Number(x.fy)===state.year&&x.grain===GRAIN&&x.budget_scope===DEFAULT_SCOPE&&x.quality_status===DEFAULT_QUALITY&&
    (!state.department||x.department===state.department)&&
    (!state.query||String(x.agency||"").toLowerCase().includes(state.query)||String(x.department||"").toLowerCase().includes(state.query))
  ).sort((a,b)=>Number(b.amount)-Number(a.amount));
}
function renderAgencyRows(){
  const rows=selectedRows(),visible=rows.slice(0,state.visibleCount);
  $("agency-rows").innerHTML=visible.length?visible.map(r=>
    `<tr><td>${escapeHTML(r.agency)}</td><td>${escapeHTML(r.department)}</td><td class="num">${money(Number(r.amount))}</td><td>${auditTag(r.quality_status)}</td></tr>`
  ).join(""):'<tr><td colspan="4" class="empty">No records match the selected year and filters within this grain, scope, and status.</td></tr>';
  $("agency-count").textContent=`Showing ${visible.length} of ${rows.length}`;
  const more=$("load-more");more.hidden=visible.length>=rows.length;
  more.textContent=`Load more records · ${Math.min(25,rows.length-visible.length)} remaining`;
  $("agency-status").textContent=`${rows.length} matching institution records · FY${state.year} · one locked grain.`;
}
function renderLedger(){
  $("scope-label").textContent=friendlyStatus(DEFAULT_SCOPE);
  $("scope-label").title=`Source code: ${DEFAULT_SCOPE}`;
  $("quality-label").textContent=friendlyStatus(DEFAULT_QUALITY);
  $("quality-label").title=`Source code: ${DEFAULT_QUALITY}`;
  $("grain-label").textContent=GRAIN;
  renderAgencyRows();renderExpenseRows();
}
function selectedExpenses(){
  return state.expenses.rows.filter(x=>
    Number(x.fy)===state.year&&x.grain===GRAIN&&x.budget_scope===DEFAULT_SCOPE&&x.quality_status===DEFAULT_QUALITY&&
    (!state.department||x.department===state.department)
  ).sort((a,b)=>Number(b.amount)-Number(a.amount));
}
function renderExpenseRows(){
  const rows=selectedExpenses(),visible=rows.slice(0,state.expenseVisibleCount);
  const max=Math.max(1,...rows.map(x=>Number(x.amount)));
  $("expense-chart").innerHTML=visible.length?visible.map(x=>{
    const width=Math.max(0,Number(x.amount)/max*100);
    return `<div class="expense-row"><div class="expense-name">${escapeHTML(x.expense)}</div><div class="expense-track"><div class="expense-fill" style="width:${width}%"></div></div><div class="expense-value">${shortMoney(Number(x.amount))}</div></div>`;
  }).join(""):'<div class="empty">No expense records match the selected filters. No substitute values are displayed.</div>';
  $("expense-count").textContent=`Showing ${visible.length} of ${rows.length}`;
  const more=$("expense-load-more");more.hidden=visible.length>=rows.length;
  more.textContent=`Load more classifications · ${Math.min(10,rows.length-visible.length)} remaining`;
  $("expense-status").textContent=`${rows.length} expense classifications · same locked grain, scope, year, and quality filter as the institution register.`;
}
function renderCoverage(){
  const rows=Array.isArray(state.coverage)?state.coverage:(state.coverage.rows||[]);
  const visible=rows.slice(0,state.coverageVisibleCount);
  $("coverage-grid").innerHTML=visible.length?visible.map(x=>
    `<article class="coverage-card"><div class="coverage-year">FY${escapeHTML(x.year??"—")}</div><div class="coverage-status" title="Source code: ${escapeHTML(x.status||"status not supplied")}">${escapeHTML(friendlyStatus(x.status||"status not supplied"))}</div><p>${escapeHTML(x.notes||x.note||"No additional note supplied.")}</p></article>`
  ).join(""):'<div class="empty">No coverage records are available in this data file.</div>';
  $("coverage-count").textContent=`Showing ${visible.length} of ${rows.length}`;
  const more=$("coverage-load-more");more.hidden=visible.length>=rows.length;
  more.textContent=`Load more coverage records · ${Math.min(9,rows.length-visible.length)} remaining`;
}
init().catch(error=>{
  ["national-status","agency-status","expense-status","coverage-grid"].forEach(id=>showMissing(id,error));
});
