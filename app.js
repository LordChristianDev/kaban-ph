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
const $ = (id) => document.getElementById(id);
const state = { national:null, departments:null, agencies:null, expenses:null, coverage:null, meta:null, year:2026, department:"", query:"", visibleCount:25, expenseVisibleCount:10, coverageVisibleCount:9 };
const money = n => new Intl.NumberFormat("en-PH",{style:"currency",currency:"PHP",maximumFractionDigits:0}).format(n);
const shortMoney = n => {
  if (Math.abs(n)>=1e12) return "₱"+(n/1e12).toFixed(2)+"T";
  if (Math.abs(n)>=1e9) return "₱"+(n/1e9).toFixed(2)+"B";
  if (Math.abs(n)>=1e6) return "₱"+(n/1e6).toFixed(1)+"M";
  return money(n);
};
function fail(id, message){ const el=$(id); if(el){el.textContent=message;el.classList.add("error");} }
async function load(path){const r=await fetch(path,{cache:"no-store"});if(!r.ok)throw new Error(`${path}: HTTP ${r.status}`);return r.json();}
function showMissing(id, error){fail(id,`DATA UNAVAILABLE — ${error.message}. Run python3 build_kaban_data.py and reload this page.`);}
async function init(){
  const entries=Object.entries(DATA);
  const results=await Promise.allSettled(entries.map(([,p])=>load(p)));
  const errors=[];
  results.forEach((r,i)=>{if(r.status==="fulfilled")state[entries[i][0]]=r.value;else errors.push(r.reason.message);});
  if(!state.national) showMissing("national-status",new Error(errors.find(x=>x.includes(DATA.national))||"national data file missing"));
  else renderNational();
  if(!state.agencies||!state.expenses){
    const e=new Error(errors.filter(x=>x.includes("agencies")||x.includes("expenses")).join("; ")||"agency/expense data missing");
    showMissing("agency-status",e);showMissing("expense-status",e);
    $("agency-rows").innerHTML='<tr><td colspan="4" class="empty">Agency and expense data unavailable. Generate the local data slices before deployment.</td></tr>';
    $("expense-chart").innerHTML='<div class="empty">Expense data unavailable. No sample values are shown.</div>';
  }else{
    populateControls();renderLedger();
  }
  if(!state.coverage) showMissing("coverage-grid",new Error(errors.find(x=>x.includes(DATA.coverage))||"coverage data missing"));
  else renderCoverage();
}
function renderNational(){
  const rows=(state.national.national||[]).filter(x=>x.total_php!==null&&x.total_php!==undefined&&x.total_php!==""&&Number.isFinite(Number(x.total_php)));
  const latest=rows.filter(x=>x.year<=2026).sort((a,b)=>b.year-a.year)[0];
  $("national-latest").textContent=latest?shortMoney(Number(latest.total_php)):"Not reported";
  $("national-status").textContent=rows.length?`${rows.length} reported annual totals · missing / null years are intentionally omitted.`:"No verified national totals are available in this source.";
  const max=Math.max(1,...rows.map(x=>Number(x.total_php)));
  $("national-chart").innerHTML=rows.sort((a,b)=>a.year-b.year).map(x=>`<div class="bar-item ${latest&&x.year===latest.year?"latest":""}" title="FY${x.year}: ${money(Number(x.total_php))}"><div class="bar" style="height:${Math.max(1,Number(x.total_php)/max*100)}%"></div><span class="bar-year">${String(x.year).slice(2)}</span></div>`).join("");
  $("national-note").textContent=latest?`Latest non-null source total: FY${latest.year}. ${latest.note||""}`:"The source series contains no non-null national total.";
}
function populateControls(){
  const years=[...new Set(state.agencies.rows.map(x=>x.fy))].sort((a,b)=>b-a);
  $("year-select").innerHTML=years.map(y=>`<option value="${y}" ${y===2026?"selected":""}>FY${y}</option>`).join("");
  const deps=[...new Set(state.agencies.rows.map(x=>x.department).filter(Boolean))].sort();
  $("department-select").innerHTML='<option value="">All departments</option>'+deps.map(d=>`<option>${escapeHTML(d)}</option>`).join("");
  $("year-select").addEventListener("change",e=>{state.year=Number(e.target.value);state.visibleCount=25;renderLedger();});
  $("department-select").addEventListener("change",e=>{state.department=e.target.value;state.visibleCount=25;renderLedger();});
  $("agency-search").addEventListener("input",e=>{state.query=e.target.value.toLowerCase();state.visibleCount=25;renderLedger();});
  $("load-more").addEventListener("click",()=>{state.visibleCount+=25;renderAgencyRows();});
  $("expense-load-more").addEventListener("click",()=>{state.expenseVisibleCount+=10;renderExpenseRows();});
  $("coverage-load-more").addEventListener("click",()=>{state.coverageVisibleCount+=9;renderCoverage();});
  renderLedger();
}
function selectedRows(){return state.agencies.rows.filter(x=>x.fy===state.year&&x.grain===GRAIN&&x.budget_scope===DEFAULT_SCOPE&&x.quality_status===DEFAULT_QUALITY&&(!state.department||x.department===state.department)&&(!state.query||x.agency.toLowerCase().includes(state.query)||x.department.toLowerCase().includes(state.query)));}
function friendlyStatus(code){
  const labels={
    reconciled_to_existing_extract:"Matched to prior extract",
    source_normalized_pending_pdf_reconciliation:"Normalized, awaiting PDF check",
    vision_control_reconciled_pending_review:"OCR-checked, pending review",
    existing_gaa_extract_scope:"Scoped GAA extract (not full all-scope total)"
  };
  return labels[code]||String(code||"Status not supplied").replaceAll("_"," ");
}
function auditTag(code){return `<span class="data-tag" title="Source code: ${escapeHTML(code)}">${escapeHTML(friendlyStatus(code))}<span class="audit-code"> · ${escapeHTML(code)}</span></span>`;}
function renderAgencyRows(){
  const rows=selectedRows().sort((a,b)=>b.amount-a.amount);
  const visible=rows.slice(0,state.visibleCount);
  $("agency-rows").innerHTML=visible.length?visible.map(r=>`<tr><td>${escapeHTML(r.agency)}</td><td>${escapeHTML(r.department)}</td><td class="num">${money(r.amount)}</td><td>${auditTag(r.quality_status)}</td></tr>`).join(""):'<tr><td colspan="4" class="empty">No rows match this year and filter within the selected grain, scope and reconciliation status.</td></tr>';
  $("agency-count").textContent=`Showing ${visible.length} of ${rows.length}`;
  const more=$("load-more");more.hidden=visible.length>=rows.length;more.textContent=`Load more institutions (${Math.min(25,rows.length-visible.length)} more)`;
  $("agency-status").textContent=`${rows.length} matching institution rows · FY${state.year} · one grain only.`;
}
function renderLedger(){
  $("scope-label").textContent=friendlyStatus(DEFAULT_SCOPE);
  $("scope-label").title=`Source code: ${DEFAULT_SCOPE}`;
  $("quality-label").textContent=friendlyStatus(DEFAULT_QUALITY);
  $("quality-label").title=`Source code: ${DEFAULT_QUALITY}`;
  $("grain-label").textContent=GRAIN;
  renderAgencyRows();
  state.expenseVisibleCount=10;
  renderExpenseRows();
}
function selectedExpenses(){
  return state.expenses.rows.filter(x=>x.fy===state.year&&x.grain===GRAIN&&x.budget_scope===DEFAULT_SCOPE&&x.quality_status===DEFAULT_QUALITY&&(!state.department||x.department===state.department)).sort((a,b)=>b.amount-a.amount);
}
function renderExpenseRows(){
  const expenses=selectedExpenses();
  const visible=expenses.slice(0,state.expenseVisibleCount);
  const max=Math.max(1,...expenses.map(x=>x.amount));
  $("expense-chart").innerHTML=visible.length?visible.map(x=>`<div class="expense-row"><div class="expense-name">${escapeHTML(x.expense)}</div><div class="expense-track"><div class="expense-fill" style="width:${Math.max(0,x.amount/max*100)}%"></div></div><div class="expense-value">${shortMoney(x.amount)}</div></div>`).join(""):'<div class="empty">No expense rows match the selected filters. No substitute values are displayed.</div>';
  $("expense-count").textContent=`Showing ${visible.length} of ${expenses.length}`;
  const more=$("expense-load-more");more.hidden=visible.length>=expenses.length;more.textContent=`Load more expense classifications (${Math.min(10,expenses.length-visible.length)} more) ↓`;
  $("expense-status").textContent=`${expenses.length} expense classifications · same locked grain, scope and quality filter as the agency ledger.`;
}
function renderCoverage(){
  const rows=state.coverage.rows||state.coverage;
  const visible=rows.slice(0,state.coverageVisibleCount);
  $("coverage-grid").innerHTML=visible.length?visible.map(x=>`<article class="coverage-card"><div class="coverage-year">FY${x.year}</div><div class="coverage-status" title="Source code: ${escapeHTML(x.status||"status not supplied")}">${escapeHTML(friendlyStatus(x.status||"status not supplied"))}</div><p>${escapeHTML(x.notes||x.note||"No additional note supplied.")}</p></article>`).join(""):'<div class="empty">No coverage records are available in this data file.</div>';
  $("coverage-count").textContent=`Showing ${visible.length} of ${rows.length}`;
  const more=$("coverage-load-more");more.hidden=visible.length>=rows.length;more.textContent=`Load more coverage records (${Math.min(9,rows.length-visible.length)} more) ↓`;
}
function escapeHTML(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
init().catch(e=>{showMissing("national-status",e);showMissing("agency-status",e);showMissing("expense-status",e);});
