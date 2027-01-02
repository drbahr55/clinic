/* ===== شفاء — نظام إدارة العيادات ===== */
const SUPABASE_URL = 'https://hzrqrhbcgvzsxvovymhi.supabase.co';
const SUPABASE_KEY = 'sb_publishable_c9mNfRO3HBmbAPjXxUFd4g_Q0J4muNQ';
const IS_DEMO_PATH = location.pathname.replace(/\/+$/, '').endsWith('/demo');
const SCHEMA = window.SHIFA_SCHEMA || (IS_DEMO_PATH ? 'demo' : 'public');
const DEMO = !!window.SHIFA_DEMO || IS_DEMO_PATH;
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true }, db: { schema: SCHEMA } });

const S = {
  session: null, profile: null, settings: null, branches: [],
  branch: '', route: '', params: {}, cache: {}
};

/* ---------- helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const canMoney = () => ['admin', 'doctor'].includes(S.profile?.role);
const money = (v) => canMoney() ? num(v).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ' + (S.settings?.currency || 'ج.م') : '—';
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtTime = (iso) => { if (!iso) return ''; const d = new Date(iso); const h = d.getHours(); const m = pad(d.getMinutes()); const ap = h < 12 ? 'ص' : 'م'; const h12 = h % 12 === 0 ? 12 : h % 12; return `${h12}:${m} ${ap}`; };
const fmtHm = (hm) => {
  if (!hm) return '';
  const [h0, m] = String(hm).split(':').map(Number);
  const h = h0 % 24;
  const ap = h0 >= 24 || h < 12 ? 'ص' : 'م';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m || 0)} ${ap}`;
};
const fmtDay = (iso) => iso ? new Date(iso).toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
const fmtShort = (iso) => iso ? new Date(iso).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short' }) : '';
const dayName = (d) => d.toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long' });
const DAY_SHORT = ['أحد', 'اتنين', 'تلات', 'أربع', 'خميس', 'جمعة', 'سبت'];
const shortDay = (d) => DAY_SHORT[d.getDay()];
const initials = (name) => (name || '؟').trim().replace(/^(د\.|أ\.|م\.)\s*/, '').charAt(0);

const ROLE_LABEL = { admin: 'مدير', doctor: 'دكتور', reception: 'استقبال' };
const ROLE_CHIP = { admin: 'gold', doctor: 'green', reception: 'blue' };
const STATUS = {
  booked: { t: 'محجوز', c: 'blue' }, arrived: { t: 'وصل', c: 'amber' },
  exam: { t: 'في الفحص', c: 'gold' }, in: { t: 'داخل عند الطبيب', c: 'green' },
  done: { t: 'خلص', c: 'grey' }, cancelled: { t: 'ملغي', c: 'red' }
};
const can = (roles) => roles.includes(S.profile?.role);

function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(t._tm); t._tm = setTimeout(() => t.classList.remove('show'), ms);
}
function openSheet(html) {
  const w = $('#sheet'); w.innerHTML = `<div class="sheet">${html}</div>`; w.classList.remove('hidden');
}
function closeSheet() { const w = $('#sheet'); w.classList.add('hidden'); w.innerHTML = ''; }
$('#sheet')?.addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });

async function q(promise) {
  const { data, error } = await promise;
  if (error) { console.error(error); throw new Error(error.message || 'خطأ في الاتصال'); }
  return data;
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message || 'حصل خطأ'); } };

/* ---------- boot ---------- */
async function boot() {
  const { data } = await sb.auth.getSession();
  S.session = data?.session || null;
  if (S.session) await loadProfile();
  render();
}
async function loadProfile() {
  const rows = await q(sb.from('profiles').select('*').eq('id', S.session.user.id).limit(1));
  S.profile = rows[0] || null;
  if (!S.profile) return;
  const sets = await q(sb.from('settings').select('*').limit(1));
  S.settings = sets[0] || null;
  S.branches = await q(sb.from('branches').select('*').order('sort'));
  if (S.profile.role === 'reception') S.branch = S.profile.branch_id || '';
  else S.branch = localStorage.getItem('shifa_branch') || '';
}

/* ---------- router ---------- */
function parseHash() {
  const raw = (location.hash || '#/home').replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const params = {};
  new URLSearchParams(qs || '').forEach((v, k) => params[k] = v);
  return { route: parts[0] || 'home', id: parts[1] || '', params };
}
window.addEventListener('hashchange', () => { closeSheet(); render(); });

function go(hash) { location.hash = hash; }

function render() {
  const app = $('#app');
  if (!S.session || !S.profile) { app.innerHTML = loginView(); bindLogin(); return; }
  const { route, id, params } = parseHash();
  S.route = route; S.params = params;
  app.innerHTML = shell(route, bodyView(route, id, params));
  bindShell();
  const loader = { home: renderHome, appointments: renderAppointments, patients: renderPatients, patient: renderPatient, visit: renderVisit, invoices: renderInvoices, invoice: renderInvoice, reports: renderReports, users: renderUsers, settings: renderSettings, more: renderMore, newappt: renderNewAppt, branches: renderBranches };
  Promise.resolve((loader[route] || renderHome)(id, params)).catch((e) => {
    console.error(e);
    const c = $('.content');
    if (c) c.innerHTML = `<div class="card center"><div style="font-size:28px">⚠️</div><div style="font-weight:700;margin-top:6px">تعذر تحميل الشاشة</div><div class="small muted">${esc(e.message || '')}</div><button class="btn ghost sm" style="margin-top:10px" onclick="render()">حاول تاني</button></div>`;
  });
}

function loginView() {
  return `<div class="login-wrap">
    <div class="login-brand"><img class="login-photo" src="./doctor.jpg" alt=""><div class="lg">شفاء</div><div class="sl">نظام إدارة العيادات والمراكز الطبية</div></div>
    <div class="login-card">
      <h2>تسجيل الدخول</h2>
      <p class="sub">ادخل باسم المستخدم وكلمة السر</p>
      <form id="login-form">
        <div class="field"><label>اسم المستخدم</label><input id="lg-user" autocomplete="username" placeholder="admin" required></div>
        <div class="field"><label>كلمة السر</label><input id="lg-pass" type="password" autocomplete="current-password" placeholder="••••••••" required></div>
        <button class="btn block" type="submit" id="lg-btn">دخول</button>
      </form>
      <p class="small muted center" style="margin:12px 0 0">نسخة تجريبية جاهزة للعرض</p>
    </div>
    <div class="login-foot">شفاء © 2027 — كل الحقوق محفوظة</div>
  </div>`;
}
function bindLogin() {
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#lg-btn'); btn.disabled = true; btn.textContent = 'جاري الدخول…';
    const user = $('#lg-user').value.trim().toLowerCase();
    const pass = $('#lg-pass').value;
    try {
      const email = user.includes('@') ? user : `${user}@shifa.app`;
      const { data, error } = await sb.auth.signInWithPassword({ email, password: pass });
      if (error) throw new Error('اسم المستخدم أو كلمة السر غلط');
      S.session = data.session;
      await loadProfile();
      if (!S.profile) { await sb.auth.signOut(); S.session = null; throw new Error('الحساب مش مفعّل — كلّم مدير العيادة'); }
      location.hash = '#/home'; render();
    } catch (err) {
      toast(err.message || 'تعذر الدخول');
      btn.disabled = false; btn.textContent = 'دخول';
    }
  });
}

function shell(route, body) {
  const name = S.profile?.full_name || '';
  const tabs = [
    ['home', 'الرئيسية', '🏠'], ['appointments', 'المواعيد', '📅'], ['patients', 'المرضى', '👥'],
    ['invoices', 'الفواتير', '🧾'], ['more', 'المزيد', '☰']
  ];
  const activeOf = { home: 'home', appointments: 'appointments', newappt: 'appointments', patients: 'patients', patient: 'patients', visit: 'patients', invoices: 'invoices', invoice: 'invoices', reports: 'more', users: 'more', settings: 'more', more: 'more' };
  return `
  <header class="appbar">
    <div class="brand">
      <div class="brand-photo"><img src="./doctor.jpg" alt=""></div>
      <div><h1>${esc(S.settings?.clinic_name || 'شفاء')}</h1><div class="sub">${esc(S.settings?.specialty || 'إدارة العيادة')}</div></div>
    </div>
    <div class="spacer"></div>
    <button class="branch-btn" id="btn-branch">📍 ${esc(branchLabel())}</button>
    <button class="icon-btn" id="btn-user" title="${esc(name)}">${esc(initials(name))}</button>
  </header>
  <main class="content">${body}</main>
  <nav class="tabbar">${tabs.map(([r, t, ic]) => `<a href="#/${r}" class="${activeOf[route] === r ? 'on' : ''}"><span class="ic">${ic}</span>${t}</a>`).join('')}</nav>`;
}
function branchLabel() {
  if (!S.branch) return 'كل الفروع';
  return S.branches.find(b => b.id === S.branch)?.name || 'الفرع';
}
function bindShell() {
  $('#btn-branch')?.addEventListener('click', () => {
    if (S.profile.role === 'reception') {
      openSheet(`<h3>فرعك</h3><div class="kv"><span class="k">الفرع</span><span class="v">${esc(branchLabel())}</span></div>
        <div class="small muted" style="margin-top:8px">الاستقبال بيسجّل على فرعه بس. لو محتاج تغيير الفرع كلّم المدير.</div>`);
      return;
    }
    openSheet(`<h3>اختيار الفرع</h3>
      <div class="list">
        <div class="item" data-br-pick=""><div class="avatar">🏥</div><div class="grow"><div class="t">كل الفروع</div><div class="s">مواعيد وإيراد الفرعين مع بعض</div></div>${S.branch === '' ? '<span class="chip green">الحالي</span>' : ''}</div>
        ${S.branches.map(b => `<div class="item" data-br-pick="${b.id}"><div class="avatar">📍</div><div class="grow"><div class="t">${esc(b.name)}</div><div class="s">${esc(b.hours_from)} - ${esc(b.hours_to)}</div></div>${S.branch === b.id ? '<span class="chip green">الحالي</span>' : ''}</div>`).join('')}
      </div>`);
    $$('[data-br-pick]').forEach(el => el.addEventListener('click', () => {
      S.branch = el.dataset.brPick;
      localStorage.setItem('shifa_branch', S.branch);
      closeSheet(); render();
    }));
  });
  $('#btn-user')?.addEventListener('click', () => {
    openSheet(`<h3>${esc(S.profile.full_name)}</h3>
      <div class="kv"><span class="k">الصلاحية</span><span class="v">${ROLE_LABEL[S.profile.role] || S.profile.role}</span></div>
      <div class="kv"><span class="k">اسم المستخدم</span><span class="v">${esc(S.profile.username || '')}</span></div>
      <div class="row" style="margin-top:14px">
        <button class="btn ghost grow" onclick="location.hash='#/settings';closeSheet()">الإعدادات</button>
        <button class="btn danger grow" id="btn-logout">خروج</button>
      </div>`);
    $('#btn-logout').addEventListener('click', async () => { await sb.auth.signOut(); S.session = null; S.profile = null; closeSheet(); location.hash = ''; render(); });
  });
}
function crossSvg() {
  return `<svg width="19" height="19" viewBox="0 0 24 24" fill="none"><path d="M12 3v18M3 12h18" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="12" r="9" stroke="rgba(255,255,255,.35)" stroke-width="1.6"/></svg>`;
}
function bodyView(route, id, params) { return `<div class="boot-text">جاري التحميل…</div>`; }

/* ================= الرئيسية ================= */
async function renderHome() {
  const c = $('.content');
  const start = new Date(today() + 'T00:00:00');
  const end = addDays(start, 1);
  let qa = sb.from('appointments').select('*, patients(full_name,phone), branches(name)').gte('scheduled_at', start.toISOString()).lt('scheduled_at', end.toISOString()).order('scheduled_at');
  let qi = canMoney()
    ? sb.from('invoices').select('total,paid,method,created_at,branch_id').gte('created_at', start.toISOString()).lt('created_at', end.toISOString())
    : sb.from('invoice_front').select('created_at,branch_id').gte('created_at', start.toISOString()).lt('created_at', end.toISOString());
  if (S.branch) { qa = qa.eq('branch_id', S.branch); qi = qi.eq('branch_id', S.branch); }
  const [appts, invs, pats] = await Promise.all([
    q(qa), q(qi),
    q(sb.from('patients').select('id'))
  ]);
  const revenue = invs.reduce((a, i) => a + num(i.paid), 0);
  const due = invs.reduce((a, i) => a + Math.max(0, num(i.total) - num(i.paid)), 0);
  const done = appts.filter(a => a.status === 'done').length;
  const waiting = appts.filter(a => ['booked', 'arrived', 'in'].includes(a.status)).length;
  const greeting = (() => { const h = new Date().getHours(); return h < 12 ? 'صباح الخير' : h < 18 ? 'مساء الخير' : 'مساء الخير'; })();

  c.innerHTML = `
    ${DEMO ? `<div class="demo-bar">🧪 <span>نسخة تجريبية للعرض — البيانات وهمية ومش بتأثر على نسخة التشغيل</span></div>` : ''}
    <div class="hero">
      <div class="day">${fmtDay(new Date().toISOString())}</div>
      <div class="name">${esc(S.settings?.clinic_name || 'عيادتي')}</div>
      <div class="day" style="margin-top:6px;opacity:.85">${esc(S.profile.full_name)} · ${greeting}</div>
    </div>
    <div class="stats" style="margin-top:12px">
      <div class="stat"><div class="k">مرضى خلصوا</div><div class="v teal">${done}</div><div class="hint">من ${appts.length} موعد</div></div>
      <div class="stat"><div class="k">إجمالي المرضى</div><div class="v">${pats.length}</div><div class="hint">في ملف العيادة</div></div>
      <div class="stat"><div class="k">فواتير النهاردة</div><div class="v">${invs.length}</div><div class="hint">${canMoney() ? money(revenue) + ' محصّل' : 'متابعة الفواتير'}</div></div>
      ${canMoney() ? `<div class="stat"><div class="k">متبقي على المرضى</div><div class="v gold">${money(due)}</div><div class="hint">لسه ما اتحصّلش</div></div>` : ''}
    </div>
    <div class="row" style="margin-top:12px">
      <button class="btn soft grow" onclick="location.hash='#/patients?new=1'">+ مريض</button>
      <button class="btn soft grow" onclick="quickBook()">⚡ حجز سريع</button>
      ${canMoney() ? `<button class="btn grow" onclick="location.hash='#/invoices?new=1'">+ فاتورة</button>` : ''}
    </div>
    <div class="section-title">مواعيد النهاردة</div>
    <div class="list" id="today-list">
      ${appts.length ? appts.map(a => apptRow(a)).join('') : `<div class="empty">مفيش مواعيد النهاردة — أضف موعد جديد</div>`}
    </div>
  `;
  bindRows();
}

function apptRow(a, pos) {
  const st = STATUS[a.status] || STATUS.booked;
  return `<div class="item" data-appt="${a.id}">
    <div class="avatar">${esc(initials(a.patients?.full_name))}</div>
    <div class="grow">
      <div class="t">${esc(a.patients?.full_name || 'مريض')} <span class="chip ${st.c}">${st.t}</span>${a.source === 'online' ? ' <span class="chip gold">أونلاين</span>' : ''}${pos ? ` <span class="chip grey">دور ${pos}</span>` : ''}</div>
      <div class="s">${esc(a.reason || 'كشف')}${a.branches?.name ? ' · ' + esc(a.branches.name) : ''}</div>
    </div>
    <div class="end"><div class="time">${fmtTime(a.scheduled_at)}</div><div class="s">${fmtShort(a.scheduled_at)}</div></div>
  </div>`;
}
function bindRows() {
  $$('[data-appt]').forEach(el => el.addEventListener('click', () => openAppt(el.dataset.appt)));
  $$('[data-patient]').forEach(el => el.addEventListener('click', () => go('#/patient/' + el.dataset.patient)));
}

/* ================= المواعيد ================= */
async function renderAppointments(id, params) {
  const c = $('.content');
  const day = params.d || today();
  const branch = params.b !== undefined ? params.b : S.branch;
  const status = params.s || '';
  const start = new Date(day + 'T00:00:00');
  const end = addDays(start, 1);
  let query = sb.from('appointments').select('*, patients(full_name,phone), branches(name)')
    .gte('scheduled_at', start.toISOString()).lt('scheduled_at', end.toISOString()).order('scheduled_at');
  if (branch) query = query.eq('branch_id', branch);
  if (status) query = query.eq('status', status);
  const appts = await q(query);

  const strip = [];
  for (let i = -2; i <= 9; i++) {
    const d = addDays(new Date(), i);
    const key = ymd(d);
    strip.push(`<button class="${key === day ? 'on' : ''}" data-day="${key}">${shortDay(d)}<b>${d.getDate()}</b></button>`);
  }
  c.innerHTML = `
    <div class="page-title">المواعيد <small>${fmtDay(start.toISOString())}</small></div>
    <div class="date-strip">${strip.join('')}</div>
    <div class="seg" style="margin:10px 0 8px" id="seg-branch">
      <button class="${branch === '' ? 'on' : ''}" data-b="">كل الفروع</button>
      ${S.branches.map(b => `<button class="${branch === b.id ? 'on' : ''}" data-b="${b.id}">${esc(b.name)}</button>`).join('')}
    </div>
    <div class="seg" style="margin-bottom:12px" id="seg-status">
      ${[['', 'الكل']].concat(Object.entries(STATUS).map(([k, v]) => [k, v.t])).map(([k, t]) => `<button class="${status === k ? 'on' : ''}" data-s="${k}">${t}</button>`).join('')}
    </div>
    <div class="row" style="margin-bottom:8px">
      <button class="btn grow" onclick="quickBook()">⚡ حجز سريع</button>
      <button class="btn ghost" onclick="callNext()">🔔 نداء الدور</button>
    </div>
    <div class="list" style="margin-top:12px">
      ${appts.length ? appts.map((a, i) => apptRow(a, i + 1)).join('') : `<div class="empty">مفيش مواعيد في اليوم ده</div>`}
    </div>`;
  $$('[data-day]').forEach(b => b.addEventListener('click', () => go(`#/appointments?d=${b.dataset.day}&b=${branch}&s=${status}`)));
  $$('#seg-branch [data-b]').forEach(b => b.addEventListener('click', () => go(`#/appointments?d=${day}&b=${b.dataset.b}&s=${status}`)));
  $$('#seg-status [data-s]').forEach(b => b.addEventListener('click', () => go(`#/appointments?d=${day}&b=${branch}&s=${b.dataset.s}`)));
  bindRows();
}

async function openAppt(apptId) {
  const rows = await q(sb.from('appointments').select('*, patients(full_name,phone,id), branches(name)').eq('id', apptId).limit(1));
  const a = rows[0]; if (!a) return;
  const st = STATUS[a.status] || STATUS.booked;
  openSheet(`
    <h3>${esc(a.patients?.full_name || 'مريض')}</h3>
    <div class="kv"><span class="k">الموعد</span><span class="v">${fmtDay(a.scheduled_at)} — ${fmtTime(a.scheduled_at)}</span></div>
    <div class="kv"><span class="k">الفرع</span><span class="v">${esc(a.branches?.name || '—')}</span></div>
    <div class="kv"><span class="k">الشكوى</span><span class="v">${esc(a.reason || '—')}</span></div>
    <div class="kv"><span class="k">الحالة</span><span class="v"><span class="chip ${st.c}">${st.t}</span></span></div>
    <div class="kv"><span class="k">مصدر الحجز</span><span class="v">${a.source === 'online' ? '<span class="chip gold">حجز أونلاين</span>' : 'من العيادة'}</span></div>
    <div class="kv"><span class="k">التليفون</span><span class="v"><a href="tel:${esc(a.patients?.phone || '')}">${esc(a.patients?.phone || '—')}</a></span></div>
    ${a.vitals && Object.keys(a.vitals).length ? `<div class="card" style="box-shadow:none;background:#f7fbfa;margin:10px 0;padding:10px">
      <div class="small muted" style="margin-bottom:4px">الفحص المبدئي ${a.triage_at ? '· ' + fmtTime(a.triage_at) : ''}</div>
      <div class="tag-line">
        ${a.vitals.bp ? `<span class="chip blue">ضغط ${esc(a.vitals.bp)}</span>` : ''}
        ${a.vitals.pulse ? `<span class="chip blue">نبض ${esc(a.vitals.pulse)}</span>` : ''}
        ${a.vitals.temp ? `<span class="chip blue">حرارة ${esc(a.vitals.temp)}</span>` : ''}
        ${a.vitals.weight ? `<span class="chip blue">وزن ${esc(a.vitals.weight)}</span>` : ''}
        ${a.vitals.glucose ? `<span class="chip blue">سكر ${esc(a.vitals.glucose)}</span>` : ''}
      </div>
      ${a.triage_notes ? `<div class="small muted" style="margin-top:6px">${esc(a.triage_notes)}</div>` : ''}
    </div>` : ''}
    <div class="row" style="margin:10px 0 4px">
      <button class="btn soft grow sm" id="btn-triage">${a.triage_at ? 'تعديل الفحص المبدئي' : 'الوصول والفحص المبدئي'}</button>
    </div>
    <div class="seg" style="margin:8px 0" id="st-seg">
      ${Object.entries(STATUS).map(([k, v]) => `<button class="${a.status === k ? 'on' : ''}" data-st="${k}">${v.t}</button>`).join('')}
    </div>
    <div class="row">
      <button class="btn ghost grow" onclick="closeSheet();location.hash='#/patient/${a.patient_id}'">ملف المريض</button>
      ${can(['admin', 'doctor']) ? `<button class="btn grow" id="btn-visit">بدء الزيارة</button>` : (canMoney() ? `<button class="btn grow" id="btn-inv">فاتورة</button>` : '')}
    </div>`);
  $$('#st-seg [data-st]').forEach(b => b.addEventListener('click', guard(async () => {
    await q(sb.from('appointments').update({ status: b.dataset.st }).eq('id', apptId));
    toast('تم تحديث حالة الموعد'); closeSheet(); render();
  })));
  $('#btn-triage')?.addEventListener('click', () => triageSheet(a));
  $('#btn-visit')?.addEventListener('click', () => { closeSheet(); go(`#/visit/new?appt=${apptId}&p=${a.patient_id}`); });
  $('#btn-inv')?.addEventListener('click', () => { closeSheet(); go(`#/invoices?new=1&p=${a.patient_id}`); });
}

/* ================= حجز موعد ================= */
async function renderNewAppt() {
  const c = $('.content');
  const pats = await q(sb.from('patients').select('id,full_name,phone').order('full_name').limit(400));
  const defBranch = S.branches.find(b => b.id === S.branch) || S.branches[0];
  c.innerHTML = `
    <div class="page-title">حجز موعد جديد</div>
    <div class="card">
      <div class="field"><label>المريض</label>
        <select id="ap-patient">
          <option value="">— اختر المريض —</option>
          ${pats.map(p => `<option value="${p.id}">${esc(p.full_name)} — ${esc(p.phone || '')}</option>`).join('')}
        </select>
        <div class="hint">المريض الجديد؟ <a href="#/patients?new=1">أضفه الأول</a></div>
      </div>
      <div class="field"><label>الفرع</label>
        <select id="ap-branch">${S.branches.map(b => `<option value="${b.id}" ${b.id === defBranch?.id ? 'selected' : ''}>${esc(b.name)} (${esc(b.hours_from)} - ${esc(b.hours_to)})</option>`).join('')}</select>
      </div>
      <div class="grid2">
        <div class="field"><label>التاريخ</label><input type="date" id="ap-date" value="${today()}"></div>
        <div class="field"><label>الساعة</label><input type="time" id="ap-time" value="${defBranch?.hours_from || '16:00'}"></div>
      </div>
      <div class="field"><label>سبب الزيارة</label><input id="ap-reason" placeholder="كشف / متابعة / منظار"></div>
      <div class="field"><label>سعر الكشف</label><input type="number" id="ap-fee" value="${num(S.settings?.exam_fee)}"></div>
      <button class="btn block" id="ap-save">حفظ الموعد</button>
    </div>`;
  $('#ap-save').addEventListener('click', guard(async () => {
    const pid = $('#ap-patient').value;
    if (!pid) return toast('اختر المريض');
    const date = $('#ap-date').value, time = $('#ap-time').value || '16:00';
    await q(sb.from('appointments').insert({
      patient_id: pid, branch_id: $('#ap-branch').value || null,
      doctor_id: S.profile.role === 'doctor' ? S.profile.id : null,
      scheduled_at: new Date(`${date}T${time}:00`).toISOString(),
      reason: $('#ap-reason').value.trim(), fee: num($('#ap-fee').value), created_by: S.profile.id
    }));
    toast('تم حجز الموعد'); go('#/appointments?d=' + date);
  }));
}

/* ================= المرضى ================= */
async function renderPatients(id, params) {
  const c = $('.content');
  const term = params.q || '';
  let query = sb.from('patients').select('*').order('created_at', { ascending: false }).limit(200);
  if (term) query = query.or(`full_name.ilike.%${term}%,phone.ilike.%${term}%,code.ilike.%${term}%`);
  const pats = await q(query);
  c.innerHTML = `
    <div class="page-title">المرضى <small>${pats.length} مريض</small></div>
    <div class="row" style="margin-bottom:12px">
      <input id="p-search" placeholder="ابحث بالاسم أو التليفون أو الكود" value="${esc(term)}" style="flex:1;border:1.5px solid var(--line);border-radius:13px;padding:11px 12px;background:#fff">
      <button class="btn" id="p-new">+</button>
    </div>
    <div class="list">
      ${pats.length ? pats.map(p => `<div class="item" data-patient="${p.id}">
        <div class="avatar">${esc(initials(p.full_name))}</div>
        <div class="grow"><div class="t">${esc(p.full_name)}</div>
        <div class="s">${esc(p.code || '')} · ${esc(p.phone || 'بدون تليفون')}${p.age ? ' · ' + p.age + ' سنة' : ''}</div></div>
        ${p.allergies ? '<span class="chip red">حساسية</span>' : ''}
      </div>`).join('') : `<div class="empty">مفيش نتائج</div>`}
    </div>`;
  $('#p-search').addEventListener('keydown', e => { if (e.key === 'Enter') go('#/patients?q=' + encodeURIComponent(e.target.value.trim())); });
  $('#p-new').addEventListener('click', () => patientForm());
  bindRows();
  if (params.new) patientForm();
}

function patientForm() {
  openSheet(`
    <h3>مريض جديد</h3>
    <div class="field"><label>الاسم بالكامل</label><input id="pt-name" placeholder="اسم المريض"></div>
    <div class="grid2">
      <div class="field"><label>التليفون</label><input id="pt-phone" inputmode="tel" placeholder="01xxxxxxxxx"></div>
      <div class="field"><label>السن</label><input id="pt-age" type="number" placeholder="35"></div>
    </div>
    <div class="grid2">
      <div class="field"><label>النوع</label><select id="pt-gender"><option value="male">ذكر</option><option value="female">أنثى</option></select></div>
      <div class="field"><label>العنوان</label><input id="pt-addr" placeholder="المدينة / المنطقة"></div>
    </div>
    <div class="field"><label>حساسية من أدوية؟</label><input id="pt-allergy" placeholder="مثال: بنسلين"></div>
    <div class="field"><label>ملاحظات</label><textarea id="pt-notes" placeholder="أي ملاحظات مهمة"></textarea></div>
    <button class="btn block" id="pt-save">حفظ المريض</button>`);
  $('#pt-save').addEventListener('click', guard(async () => {
    const name = $('#pt-name').value.trim();
    if (!name) return toast('اكتب اسم المريض');
    const rows = await q(sb.from('patients').insert({
      full_name: name, phone: $('#pt-phone').value.trim(), age: num($('#pt-age').value) || null,
      gender: $('#pt-gender').value, address: $('#pt-addr').value.trim(),
      allergies: $('#pt-allergy').value.trim(), notes: $('#pt-notes').value.trim(), created_by: S.profile.id
    }).select('id'));
    closeSheet(); toast('تم إضافة المريض');
    go('#/patient/' + rows[0].id);
  }));
}

async function renderPatient(patientId) {
  const c = $('.content');
  const [p] = await q(sb.from('patients').select('*').eq('id', patientId).limit(1));
  if (!p) { c.innerHTML = `<div class="empty">المريض غير موجود</div>`; return; }
  const medical = can(['admin', 'doctor']);
  const [appts, visits, files] = await Promise.all([
    q(sb.from('appointments').select('*, branches(name)').eq('patient_id', patientId).order('scheduled_at', { ascending: false }).limit(20)),
    medical ? q(sb.from('visits').select('*').eq('patient_id', patientId).order('created_at', { ascending: false }).limit(30)) : Promise.resolve([]),
    ['admin','doctor','reception'].includes(S.profile.role) ? q(sb.from('patient_files').select('id,name,mime,size,created_at').eq('patient_id', patientId).order('created_at', { ascending: false })) : Promise.resolve([])
  ]);
  c.innerHTML = `
    <div class="page-title"><span>ملف المريض</span><small>${esc(p.code || '')}</small></div>
    <div class="card">
      <div class="row">
        <div class="avatar" style="width:52px;height:52px;font-size:20px;border-radius:16px;background:#e8f3f1;color:var(--brand);display:grid;place-items:center;font-weight:800">${esc(initials(p.full_name))}</div>
        <div class="grow"><div style="font-weight:800;font-size:16px">${esc(p.full_name)}</div>
        <div class="small muted">${p.age ? p.age + ' سنة' : ''} ${p.gender === 'female' ? '· أنثى' : '· ذكر'} ${p.address ? '· ' + esc(p.address) : ''}</div></div>
      </div>
      <div class="tag-line">${p.allergies ? `<span class="chip red">حساسية: ${esc(p.allergies)}</span>` : `<span class="chip grey">لا حساسية مسجلة</span>`}
        ${p.phone ? `<a class="chip blue" href="tel:${esc(p.phone)}">${esc(p.phone)}</a>` : ''}</div>
      ${p.notes ? `<div class="small muted" style="margin-top:8px">${esc(p.notes)}</div>` : ''}
      <div class="row" style="margin-top:12px">
        <button class="btn ghost grow sm" id="p-appt">+ موعد</button>
        ${medical ? `<button class="btn grow sm" id="p-visit">+ زيارة</button>` : ''}
        ${canMoney() ? `<button class="btn soft grow sm" id="p-inv">+ فاتورة</button>` : ''}
      </div>
    </div>
    <div class="section-title">الزيارات ${medical ? '' : '<span class="chip grey">مخفي للاستقبال</span>'}</div>
    <div class="list">
      ${medical ? (visits.length ? visits.map(v => `<div class="card" style="padding:12px">
        <div class="row"><b>${esc(v.diagnosis || 'زيارة')}</b><span class="grow"></span><span class="small muted">${fmtShort(v.created_at)}</span></div>
        <div class="small muted">${esc(v.complaint || '')}</div>
        ${v.endoscopy_type ? `<div class="small" style="margin-top:4px">🔬 ${esc(v.endoscopy_type)} ${v.endoscopy_date ? '— ' + fmtShort(v.endoscopy_date) : ''}</div>` : ''}
        ${v.follow_up_date ? `<div class="small">📅 متابعة: ${fmtShort(v.follow_up_date)}</div>` : ''}
        <button class="btn ghost sm" style="margin-top:8px" data-visit="${v.id}">عرض / تعديل الزيارة</button>
      </div>`).join('') : `<div class="empty">مفيش زيارات مسجلة</div>`) : `<div class="empty">الزيارات والتشخيص ظاهرين للدكتور والمدير بس</div>`}
    </div>
    <div class="section-title">المواعيد</div>
    <div class="list">${appts.length ? appts.map(a => `<div class="item" data-appt="${a.id}">
      <div class="avatar">${fmtTime(a.scheduled_at).split(' ')[0]}</div>
      <div class="grow"><div class="t">${fmtShort(a.scheduled_at)} <span class="chip ${(STATUS[a.status] || STATUS.booked).c}">${(STATUS[a.status] || STATUS.booked).t}</span></div>
      <div class="s">${esc(a.branches?.name || '')} ${a.reason ? '· ' + esc(a.reason) : ''}</div></div></div>`).join('') : `<div class="empty">مفيش مواعيد</div>`}</div>
    <div class="section-title">المرفقات</div>
    <div class="card">
      ${files.map(f => `<div class="file-row"><span>${f.mime?.startsWith('image') ? '🖼️' : '📄'}</span><span class="grow">${esc(f.name)}</span>
        <span class="small muted">${fmtShort(f.created_at)}</span><button class="del" data-file="${f.id}">✕</button></div>`).join('') || '<div class="small muted">مفيش مرفقات</div>'}
      <input type="file" id="f-input" class="hidden" accept="image/*,.pdf">
      <button class="btn ghost block sm" style="margin-top:8px" id="f-add">+ إضافة صورة / تحليل / تقرير</button>
    </div>`;
  $('#p-appt').addEventListener('click', () => go('#/newappt'));
  $('#p-visit')?.addEventListener('click', () => go(`#/visit/new?p=${patientId}`));
  $('#p-inv')?.addEventListener('click', () => go(`#/invoices?new=1&p=${patientId}`));
  $$('[data-visit]').forEach(b => b.addEventListener('click', () => go('#/visit/' + b.dataset.visit)));
  bindRows();
  $('#f-add').addEventListener('click', () => $('#f-input').click());
  $('#f-input').addEventListener('change', guard(async (e) => {
    const file = e.target.files[0]; if (!file) return;
    if (file.size > 2.5 * 1024 * 1024) return toast('أقصى حجم 2.5 ميجا');
    const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(file); });
    await q(sb.from('patient_files').insert({ patient_id: patientId, name: file.name, mime: file.type, size: file.size, data: b64, created_by: S.profile.id }));
    toast('تم رفع المرفق'); render();
  }));
  $$('[data-file]').forEach(b => b.addEventListener('click', guard(async () => {
    await q(sb.from('patient_files').delete().eq('id', b.dataset.file)); toast('تم الحذف'); render();
  })));
}

/* ================= الزيارة ================= */
async function renderVisit(vid, params) {
  const c = $('.content');
  if (!can(['admin', 'doctor'])) { c.innerHTML = `<div class="empty">الزيارات والتشخيص للدكتور والمدير بس</div>`; return; }
  const editing = vid && vid !== 'new';
  const patientId = params.p || '';
  let v = { complaint: '', diagnosis: '', prescription: [], labs: '', vitals: {}, notes: '', endoscopy_type: '', endoscopy_date: '', follow_up_date: '' };
  let patient = null;
  if (editing) {
    [v] = await q(sb.from('visits').select('*').eq('id', vid).limit(1));
    [patient] = await q(sb.from('patients').select('*').eq('id', v.patient_id).limit(1));
  } else if (patientId) {
    [patient] = await q(sb.from('patients').select('*').eq('id', patientId).limit(1));
  }
  if (!patient) { c.innerHTML = `<div class="empty">اختر المريض الأول من قائمة المرضى</div>`; return; }
  const rx = Array.isArray(v.prescription) ? v.prescription : [];
  const vit = v.vitals || {};
  c.innerHTML = `
    <div class="page-title">${editing ? 'تعديل الزيارة' : 'زيارة جديدة'}<small>${esc(patient?.full_name || '')}</small></div>
    ${!patient ? `<div class="card"><div class="field"><label>المريض</label><select id="v-patient">${''}</select></div></div>` : ''}
    <div class="card">
      <div class="field"><label>الشكوى</label><textarea id="v-complaint" placeholder="الشكوى الحالية">${esc(v.complaint)}</textarea></div>
      <div class="field"><label>التشخيص</label><input id="v-diagnosis" placeholder="التشخيص" value="${esc(v.diagnosis)}"></div>
      <div class="grid3">
        <div class="field"><label>الضغط</label><input id="v-bp" value="${esc(vit.bp || '')}" placeholder="120/80"></div>
        <div class="field"><label>الوزن</label><input id="v-weight" type="number" value="${esc(vit.weight || '')}"></div>
        <div class="field"><label>الحرارة</label><input id="v-temp" value="${esc(vit.temp || '')}" placeholder="37"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>نوع المنظار</label>
          <select id="v-endo">
            ${['', 'منظار علوي تشخيصي', 'منظار قولوني', 'منظار علوي + عينة', 'منظار ERCP', 'منظار علاجي'].map(o => `<option value="${o}" ${v.endoscopy_type === o ? 'selected' : ''}>${o || '— لا يوجد —'}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>تاريخ المنظار</label><input type="date" id="v-endo-date" value="${v.endoscopy_date || ''}"></div>
      </div>
      <div class="field"><label>التحاليل المطلوبة</label><textarea id="v-labs" placeholder="CBC، وظائف كبد…">${esc(v.labs)}</textarea></div>
    </div>
    <div class="card">
      <div class="card-title">الروشتة</div>
      <div id="rx-list">${rx.map((r, i) => `<div class="rx"><span>💊</span><span class="grow">${esc(r.name || r)}</span><button class="del" data-rx="${i}">✕</button></div>`).join('') || '<div class="small muted">مفيش أدوية</div>'}</div>
      <div class="row" style="margin-top:6px">
        <input id="rx-input" placeholder="اسم الدواء والجرعة" style="flex:1;border:1.5px solid var(--line);border-radius:12px;padding:10px">
        <button class="btn soft sm" id="rx-add">إضافة</button>
      </div>
    </div>
    <div class="card">
      <div class="field"><label>موعد المتابعة</label><input type="date" id="v-follow" value="${v.follow_up_date || ''}"></div>
      <div class="field"><label>ملاحظات</label><textarea id="v-notes">${esc(v.notes)}</textarea></div>
      <button class="btn block" id="v-save">${editing ? 'حفظ التعديلات' : 'حفظ الزيارة'}</button>
      ${editing || !canMoney() ? '' : `<button class="btn ghost block" id="v-save-inv" style="margin-top:8px">حفظ + فاتورة</button>`}
    </div>`;
  let rxItems = rx.map(r => r.name || r);
  const paintRx = () => {
    $('#rx-list').innerHTML = rxItems.map((r, i) => `<div class="rx"><span>💊</span><span class="grow">${esc(r)}</span><button class="del" data-rx="${i}">✕</button></div>`).join('') || '<div class="small muted">مفيش أدوية</div>';
    $$('[data-rx]').forEach(b => b.addEventListener('click', () => { rxItems.splice(+b.dataset.rx, 1); paintRx(); }));
  };
  paintRx();
  $('#rx-add').addEventListener('click', () => {
    const val = $('#rx-input').value.trim(); if (!val) return;
    rxItems.push(val); $('#rx-input').value = ''; paintRx();
  });
  const save = async (withInvoice) => {
    const payload = {
      patient_id: patient.id,
      doctor_id: S.profile.id,
      complaint: $('#v-complaint').value.trim(),
      diagnosis: $('#v-diagnosis').value.trim(),
      prescription: rxItems.map(n => ({ name: n })),
      labs: $('#v-labs').value.trim(),
      vitals: { bp: $('#v-bp').value.trim(), weight: $('#v-weight').value, temp: $('#v-temp').value.trim() },
      notes: $('#v-notes').value.trim(),
      endoscopy_type: $('#v-endo').value,
      endoscopy_date: $('#v-endo-date').value || null,
      follow_up_date: $('#v-follow').value || null
    };
    let visitId = vid;
    if (editing) { await q(sb.from('visits').update(payload).eq('id', vid)); }
    else {
      const rows = await q(sb.from('visits').insert({ ...payload, appointment_id: params.appt || null }).select('id'));
      visitId = rows[0].id;
      if (params.appt) await q(sb.from('appointments').update({ status: 'done' }).eq('id', params.appt));
    }
    toast('تم حفظ الزيارة');
    go(withInvoice ? `#/invoices?new=1&p=${patient.id}&v=${visitId}` : '#/patient/' + patient.id);
  };
  $('#v-save').addEventListener('click', guard(() => save(false)));
  $('#v-save-inv')?.addEventListener('click', guard(() => save(true)));
}

/* ================= الفواتير ================= */
async function renderInvoices(id, params) {
  const c = $('.content');
  if (!can(['admin', 'doctor', 'reception'])) {
    c.innerHTML = `<div class="empty">الفواتير مش ضمن صلاحياتك</div>`; return;
  }
  const filter = params.f || 'all';
  let query = canMoney()
    ? sb.from('invoices').select('*, patients(full_name)').order('created_at', { ascending: false }).limit(100)
    : sb.from('invoice_front').select('*').order('created_at', { ascending: false }).limit(100);
  if (S.branch) query = query.eq('branch_id', S.branch);
  const rows = await q(query);
  const list = rows.filter(r => filter === 'all' ? true : filter === 'due' ? (canMoney() ? num(r.total) > num(r.paid) : !r.is_paid) : (canMoney() ? num(r.total) <= num(r.paid) : !!r.is_paid));
  const totalPaid = rows.reduce((a, r) => a + num(r.paid), 0);
  const totalDue = rows.reduce((a, r) => a + Math.max(0, num(r.total) - num(r.paid)), 0);
  c.innerHTML = `
    <div class="page-title">الفواتير <small>${rows.length} فاتورة</small></div>
    ${canMoney() ? `<div class="stats" style="margin-bottom:12px">
      <div class="stat"><div class="k">محصّل</div><div class="v teal">${money(totalPaid)}</div></div>
      <div class="stat"><div class="k">متأخر</div><div class="v gold">${money(totalDue)}</div></div>
    </div>` : ''}
    <div class="seg" style="margin-bottom:10px">
      ${[['all', 'الكل'], ['paid', 'مدفوع'], ['due', 'متبقي']].map(([k, t]) => `<button class="${filter === k ? 'on' : ''}" onclick="location.hash='#/invoices?f=${k}'">${t}</button>`).join('')}
    </div>
    ${canMoney() ? `<button class="btn block" onclick="location.hash='#/invoices?new=1'">+ فاتورة جديدة</button>` : ''}
    <div class="list" style="margin-top:12px">
      ${list.length ? list.map(r => `<div class="item" data-inv="${r.id}">
        <div class="avatar">🧾</div>
        <div class="grow"><div class="t">${esc(r.patients?.full_name || r.patient_name || 'مريض')}</div>
        <div class="s">#${r.invoice_no} · ${fmtShort(r.created_at)} · ${r.method === 'vodafone' ? 'فودافون كاش' : 'كاش'}</div></div>
        <div class="end">${canMoney() ? `<div class="time">${money(r.total)}</div>` : ''}
        <div class="s">${(canMoney() ? num(r.total) <= num(r.paid) : !!r.is_paid) ? '<span class="chip green">مدفوع</span>' : `<span class="chip amber">${canMoney() ? 'متبقي ' + money(num(r.total) - num(r.paid)) : 'متبقي'}</span>`}</div></div>
      </div>`).join('') : `<div class="empty">مفيش فواتير</div>`}
    </div>`;
  $$('[data-inv]').forEach(el => el.addEventListener('click', () => go('#/invoice/' + el.dataset.inv)));
  if (params.new) invoiceForm(params);
}

async function invoiceForm(params) {
  const pats = await q(sb.from('patients').select('id,full_name').order('full_name').limit(400));
  let items = [{ name: 'كشف', amount: num(S.settings?.exam_fee) }];
  openSheet(`
    <h3>فاتورة جديدة</h3>
    <div class="field"><label>المريض</label><select id="iv-patient"><option value="">— اختر —</option>
      ${pats.map(p => `<option value="${p.id}" ${params.p === p.id ? 'selected' : ''}>${esc(p.full_name)}</option>`).join('')}</select></div>
    <div id="iv-items"></div>
    <div class="row" style="margin:6px 0 10px">
      <input id="iv-iname" placeholder="بند (كشف / منظار / تحاليل)" style="flex:1;border:1.5px solid var(--line);border-radius:12px;padding:9px">
      <input id="iv-iamt" type="number" placeholder="المبلغ" style="width:90px;border:1.5px solid var(--line);border-radius:12px;padding:9px">
      <button class="btn soft sm" id="iv-iadd">+</button>
    </div>
    <div class="grid2">
      <div class="field"><label>خصم</label><input type="number" id="iv-disc" value="0"></div>
      <div class="field"><label>طريقة الدفع</label><select id="iv-method"><option value="cash">كاش</option><option value="vodafone">فودافون كاش</option></select></div>
    </div>
    <div class="field"><label>المدفوع الآن</label><input type="number" id="iv-paid" value="0"></div>
    <div class="card" style="box-shadow:none;background:#f7fbfa;margin-bottom:10px">
      <div class="kv"><span class="k">الإجمالي</span><span class="v" id="iv-total">0</span></div>
    </div>
    <button class="btn block" id="iv-save">حفظ الفاتورة</button>`);
  const paint = () => {
    $('#iv-items').innerHTML = items.map((it, i) => `<div class="rx"><span>•</span><span class="grow">${esc(it.name)}</span><b>${money(it.amount)}</b><button class="del" data-ii="${i}">✕</button></div>`).join('') || '<div class="small muted">مفيش بنود</div>';
    const sub = items.reduce((a, i) => a + num(i.amount), 0);
    const disc = num($('#iv-disc').value);
    $('#iv-total').textContent = money(Math.max(0, sub - disc));
    $$('[data-ii]').forEach(b => b.addEventListener('click', () => { items.splice(+b.dataset.ii, 1); paint(); }));
    const paidEl = $('#iv-paid');
    if (!paidEl.dataset.touched) paidEl.value = Math.max(0, sub - disc);
  };
  paint();
  $('#iv-disc').addEventListener('input', paint);
  $('#iv-paid').addEventListener('input', e => e.target.dataset.touched = '1');
  $('#iv-iadd').addEventListener('click', () => {
    const n = $('#iv-iname').value.trim(); const a = num($('#iv-iamt').value);
    if (!n) return toast('اكتب اسم البند');
    items.push({ name: n, amount: a }); $('#iv-iname').value = ''; $('#iv-iamt').value = ''; paint();
  });
  $('#iv-save').addEventListener('click', guard(async () => {
    const pid = $('#iv-patient').value; if (!pid) return toast('اختر المريض');
    const sub = items.reduce((a, i) => a + num(i.amount), 0);
    const disc = num($('#iv-disc').value);
    const total = Math.max(0, sub - disc);
    const paid = num($('#iv-paid').value);
    const rows = await q(sb.from('invoices').insert({
      patient_id: pid, visit_id: params.v || null, branch_id: S.branch || null, items, subtotal: sub, discount: disc, total,
      paid, method: $('#iv-method').value, created_by: S.profile.id
    }).select('id'));
    if (paid > 0) await q(sb.from('payments').insert({ invoice_id: rows[0].id, amount: paid, method: $('#iv-method').value, created_by: S.profile.id }));
    closeSheet(); toast('تم حفظ الفاتورة'); go('#/invoice/' + rows[0].id);
  }));
}

async function renderInvoice(invId) {
  const c = $('.content');
  let inv;
  if (canMoney()) {
    [inv] = await q(sb.from('invoices').select('*, patients(full_name,phone)').eq('id', invId).limit(1));
  } else {
    const [f] = await q(sb.from('invoice_front').select('*').eq('id', invId).limit(1));
    inv = f ? { ...f, patients: { full_name: f.patient_name, phone: f.patient_phone }, items: (f.item_names || []).map(n => ({ name: n })) } : null;
  }
  if (!inv) { c.innerHTML = `<div class="empty">الفاتورة غير موجودة</div>`; return; }
  const pays = canMoney() ? await q(sb.from('payments').select('*').eq('invoice_id', invId).order('created_at')) : [];
  const due = Math.max(0, num(inv.total) - num(inv.paid));
  const items = Array.isArray(inv.items) ? inv.items : [];
  const M = canMoney();
  c.innerHTML = `
    <div class="page-title">فاتورة #${inv.invoice_no}<small>${fmtShort(inv.created_at)}</small></div>
    <div class="card">
      <div class="kv"><span class="k">المريض</span><span class="v">${esc(inv.patients?.full_name || '')}</span></div>
      <div class="kv"><span class="k">التليفون</span><span class="v">${esc(inv.patients?.phone || '—')}</span></div>
      <table class="table" style="margin-top:8px">
        <thead><tr><th>البند</th>${M ? '<th>المبلغ</th>' : ''}</tr></thead>
        <tbody>${items.map(i => `<tr><td>${esc(i.name)}</td>${M ? `<td>${money(i.amount)}</td>` : ''}</tr>`).join('')}</tbody>
      </table>
      ${M ? `
      <div class="kv"><span class="k">الإجمالي قبل الخصم</span><span class="v">${money(inv.subtotal)}</span></div>
      <div class="kv"><span class="k">الخصم</span><span class="v">${money(inv.discount)}</span></div>
      <div class="kv"><span class="k">الإجمالي</span><span class="v">${money(inv.total)}</span></div>
      <div class="kv"><span class="k">المدفوع</span><span class="v">${money(inv.paid)}</span></div>
      <div class="kv"><span class="k">المتبقي</span><span class="v" style="color:${due > 0 ? 'var(--warn)' : 'var(--ok)'}">${money(due)}</span></div>` : `<div class="kv"><span class="k">حالة السداد</span><span class="v">${due > 0 ? '<span class="chip amber">متبقي</span>' : '<span class="chip green">مدفوع</span>'}</span></div>`}
    </div>
    ${M && due > 0 ? `<div class="card">
      <div class="card-title">تسجيل دفعة</div>
      <div class="grid2">
        <div class="field"><label>المبلغ</label><input type="number" id="pay-amt" value="${due}"></div>
        <div class="field"><label>الطريقة</label><select id="pay-method"><option value="cash">كاش</option><option value="vodafone">فودافون كاش</option></select></div>
      </div>
      <button class="btn block" id="pay-save">تحصيل</button>
    </div>` : `<div class="card center"><span class="chip green">الفاتورة مدفوعة بالكامل</span></div>`}
    ${M && pays.length ? `<div class="section-title">المدفوعات</div><div class="card">${pays.map(p => `<div class="kv"><span class="k">${p.method === 'vodafone' ? 'فودافون كاش' : 'كاش'}</span><span class="v">${money(p.amount)} · ${fmtShort(p.created_at)}</span></div>`).join('')}</div>` : ''}
    <div class="row" style="margin-top:12px">
      ${M ? `<button class="btn ghost grow" id="inv-wa">إرسال واتساب</button>` : ''}
      ${can(['admin']) ? `<button class="btn danger" id="inv-del">حذف</button>` : ''}
    </div>`;
  $('#pay-save')?.addEventListener('click', guard(async () => {
    const amt = num($('#pay-amt').value); if (amt <= 0) return toast('اكتب المبلغ');
    await q(sb.from('payments').insert({ invoice_id: invId, amount: amt, method: $('#pay-method').value, created_by: S.profile.id }));
    await q(sb.from('invoices').update({ paid: num(inv.paid) + amt, method: $('#pay-method').value }).eq('id', invId));
    toast('تم تسجيل الدفعة'); render();
  }));
  $('#inv-wa')?.addEventListener('click', () => {
    const phone = (inv.patients?.phone || '').replace(/^0/, '20');
    const text = `فاتورة رقم ${inv.invoice_no}\n${S.settings?.clinic_name || ''}\nالإجمالي: ${money(inv.total)}\nالمدفوع: ${money(inv.paid)}\nالمتبقي: ${money(due)}\nشكرًا لزيارتكم 🌿`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
  });
  $('#inv-del')?.addEventListener('click', guard(async () => {
    if (!confirm('حذف الفاتورة نهائيًا؟')) return;
    await q(sb.from('invoices').delete().eq('id', invId)); toast('تم الحذف'); go('#/invoices');
  }));
}

/* ================= التقارير ================= */
async function renderReports() {
  const c = $('.content');
  if (!can(['admin', 'doctor', 'reception'])) {
    c.innerHTML = `<div class="empty">التقارير مش ضمن صلاحياتك</div>`; return;
  }
  const period = S.params.pr || 'month';
  const now = new Date();
  let from = new Date(now.getFullYear(), now.getMonth(), 1);
  if (period === 'day') from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === 'week') from = addDays(now, -6);
  if (period === 'year') from = new Date(now.getFullYear(), 0, 1);
  const [invs, visits] = await Promise.all([
    canMoney()
      ? q(sb.from('invoices').select('total,paid,discount,method,created_at').gte('created_at', from.toISOString()))
      : q(sb.from('invoice_front').select('created_at,is_paid').gte('created_at', from.toISOString())),
    q(sb.from('visits').select('diagnosis,created_at').gte('created_at', from.toISOString()))
  ]);
  const revenue = invs.reduce((a, i) => a + num(i.paid), 0);
  const due = invs.reduce((a, i) => a + Math.max(0, num(i.total) - num(i.paid)), 0);
  const cash = invs.filter(i => i.method !== 'vodafone').reduce((a, i) => a + num(i.paid), 0);
  const vf = invs.reduce((a, i) => a + num(i.paid), 0) - cash;
  const diagMap = {};
  visits.forEach(v => { const d = (v.diagnosis || '').trim(); if (d) diagMap[d] = (diagMap[d] || 0) + 1; });
  const topDiag = Object.entries(diagMap).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxD = topDiag[0]?.[1] || 1;
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(new Date(), -i); const k = ymd(d);
    const sum = invs.filter(x => ymd(new Date(x.created_at)) === k).reduce((a, x) => a + num(x.paid), 0);
    days.push({ d, sum });
  }
  const maxDay = Math.max(...days.map(d => d.sum), 1);
  c.innerHTML = `
    <div class="page-title">التقارير</div>
    <div class="seg" style="margin-bottom:12px">
      ${[['day', 'اليوم'], ['week', 'أسبوع'], ['month', 'الشهر'], ['year', 'السنة']].map(([k, t]) => `<button class="${period === k ? 'on' : ''}" onclick="location.hash='#/reports?pr=${k}'">${t}</button>`).join('')}
    </div>
    <div class="stats">
      ${canMoney() ? `<div class="stat"><div class="k">الإيراد المحصّل</div><div class="v teal">${money(revenue)}</div></div>
      <div class="stat"><div class="k">متبقي على المرضى</div><div class="v gold">${money(due)}</div></div>` : ''}
      <div class="stat"><div class="k">عدد الفواتير</div><div class="v">${invs.length}</div></div>
      <div class="stat"><div class="k">زيارات / مرضى</div><div class="v">${visits.length}</div></div>
    </div>
    ${canMoney() ? `<div class="card" style="margin-top:12px">
      <div class="card-title">آخر ٧ أيام</div>
      <div class="row" style="align-items:flex-end;gap:6px;height:90px">
        ${days.map(d => `<div style="flex:1;text-align:center"><div style="height:${Math.round((d.sum / maxDay) * 66) + 4}px;background:linear-gradient(180deg,#12a594,#0e5c56);border-radius:7px"></div><div class="small muted" style="font-size:10px">${shortDay(d.d)}</div></div>`).join('')}
      </div>
    </div>
    <div class="card">
      <div class="card-title">طرق الدفع</div>
      <div class="kv"><span class="k">كاش</span><span class="v">${money(cash)}</span></div>
      <div class="kv"><span class="k">فودافون كاش</span><span class="v">${money(vf)}</span></div>
      <div class="kv"><span class="k">متوسط الفاتورة</span><span class="v">${money(invs.length ? revenue / invs.length : 0)}</span></div>
    </div>` : ''}
    <div class="card">
      <div class="card-title">أكثر التشخيصات</div>
      ${topDiag.length ? topDiag.map(([d, n]) => `<div style="margin-bottom:9px">
        <div class="row small"><span class="grow">${esc(d)}</span><b>${n}</b></div>
        <div class="bar"><i style="width:${Math.round((n / maxD) * 100)}%"></i></div></div>`).join('') : '<div class="small muted">مفيش تشخيصات مسجلة في الفترة دي</div>'}
    </div>`;
}

/* ================= المزيد ================= */
async function renderMore() {
  const c = $('.content');
  const items = [
    ['reports', '📊', 'التقارير', 'إيراد يومي وشهري وأكثر التشخيصات'],
    ['users', '👥', 'المستخدمون والصلاحيات', 'دكتور / استقبال / محاسب'],
    ['settings', '⚙️', 'إعدادات العيادة', 'الاسم، الفروع، سعر الكشف'],
    ['branches', '📍', 'الفروع والمواعيد', 'عنوان وتليفون وميعاد كل فرع']
  ];
  c.innerHTML = `
    <div class="page-title">المزيد</div>
    <div class="list">
      ${items.map(([r, ic, t, s]) => `<div class="item" onclick="location.hash='#/${r}'">
        <div class="avatar">${ic}</div><div class="grow"><div class="t">${t}</div><div class="s">${s}</div></div>
        <div class="end small muted">‹</div></div>`).join('')}
    </div>
    <div class="card" style="margin-top:12px">
      <div class="kv"><span class="k">المستخدم الحالي</span><span class="v">${esc(S.profile.full_name)}</span></div>
      <div class="kv"><span class="k">الصلاحية</span><span class="v"><span class="chip ${ROLE_CHIP[S.profile.role]}">${ROLE_LABEL[S.profile.role]}</span></span></div>
      <div class="kv"><span class="k">العيادة</span><span class="v">${esc(S.settings?.clinic_name || '')}</span></div>
      <button class="btn ghost block" style="margin-top:12px" id="m-pass">تغيير كلمة السر</button>
      <button class="btn danger block" style="margin-top:8px" id="m-out">تسجيل الخروج</button>
    </div>
    <div class="card center small muted">شفاء — نظام إدارة العيادات · الإصدار 1.0</div>`;
  $('#m-pass').addEventListener('click', changePassword);
  $('#m-out').addEventListener('click', async () => { await sb.auth.signOut(); S.session = null; S.profile = null; location.hash = ''; render(); });
}

function changePassword() {
  openSheet(`<h3>تغيير كلمة السر</h3>
    <div class="field"><label>كلمة السر الجديدة</label><input type="password" id="cp1" placeholder="8 أحرف على الأقل"></div>
    <div class="field"><label>تأكيد كلمة السر</label><input type="password" id="cp2"></div>
    <button class="btn block" id="cp-save">حفظ</button>`);
  $('#cp-save').addEventListener('click', guard(async () => {
    const p1 = $('#cp1').value, p2 = $('#cp2').value;
    if (p1.length < 8) return toast('كلمة السر 8 أحرف على الأقل');
    if (p1 !== p2) return toast('كلمتين السر مختلفين');
    const { error } = await sb.auth.updateUser({ password: p1 });
    if (error) throw new Error(error.message);
    closeSheet(); toast('تم تغيير كلمة السر');
  }));
}

/* ================= المستخدمون ================= */
async function renderUsers() {
  const c = $('.content');
  if (!can(['admin'])) { c.innerHTML = `<div class="empty">إدارة المستخدمين للمدير بس</div>`; return; }
  const users = (await q(sb.rpc('list_users'))) || [];
  const clinics = (await q(sb.rpc('list_clinics'))) || [];
  c.innerHTML = `
    <div class="page-title">المستخدمون <small>${users.length} حساب</small></div>
    <div class="list">
      ${users.map(u => `<div class="item">
        <div class="avatar">${esc(initials(u.full_name))}</div>
        <div class="grow"><div class="t">${esc(u.full_name)} <span class="chip ${ROLE_CHIP[u.role]}">${ROLE_LABEL[u.role]}</span></div>
        <div class="s">${esc(u.username || '')}@shifa.app ${u.active ? '' : '· موقوف'} · ${esc(u.clinic_name || 'بدون عيادة')}</div></div>
        <div class="end" style="display:flex;flex-direction:column;gap:6px;align-items:flex-end">
          <button class="btn ghost sm" data-usr="${u.id}">${u.active ? 'إيقاف' : 'تفعيل'}</button>
          <select data-move="${u.id}" style="font-size:11.5px;border:1.5px solid var(--line);border-radius:10px;padding:4px">
            ${clinics.map(cl => `<option value="${cl.id}" ${cl.id === u.clinic_id ? 'selected' : ''}>${esc(cl.name)}</option>`).join('')}
          </select>
        </div>
      </div>`).join('')}
    </div>
    <div class="card" style="margin-top:12px">
      <div class="card-title">إضافة مستخدم</div>
      <div class="field"><label>الاسم</label><input id="u-name" placeholder="د. أحمد / أ. منى"></div>
      <div class="grid2">
        <div class="field"><label>اسم المستخدم</label><input id="u-user" placeholder="ahmed"></div>
        <div class="field"><label>الصلاحية</label><select id="u-role">
          <option value="doctor">دكتور</option><option value="reception">استقبال</option>
          <option value="admin">مدير</option></select></div>
      </div>
      <div class="field"><label>كلمة السر</label><input id="u-pass" type="text" placeholder="8 أحرف على الأقل">
        <div class="hint">اسم الدخول هيبقى: اسم المستخدم + @shifa.app</div></div>
      <button class="btn block" id="u-add">إضافة الحساب</button>
    </div>`;
  $$('[data-usr]').forEach(b => b.addEventListener('click', guard(async () => {
    const u = users.find(x => x.id === b.dataset.usr);
    if (u.id === S.profile.id) return toast('مش ممكن توقف حسابك');
    await q(sb.from('profiles').update({ active: !u.active }).eq('id', u.id));
    toast('تم التحديث'); render();
  })));
  $$('[data-move]').forEach(sel => sel.addEventListener('change', guard(async () => {
    await q(sb.rpc('assign_user_clinic', { p_user: sel.dataset.move, p_clinic: sel.value }));
    toast('تم نقل المستخدم للعيادة'); render();
  })));
  $('#u-add').addEventListener('click', guard(async () => {
    const name = $('#u-name').value.trim(), username = $('#u-user').value.trim().toLowerCase(), role = $('#u-role').value, pass = $('#u-pass').value;
    if (!name || !username) return toast('اكتب الاسم واسم المستخدم');
    if (pass.length < 8) return toast('كلمة السر 8 أحرف على الأقل');
    const tmp = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await tmp.auth.signUp({ email: `${username}@shifa.app`, password: pass });
    if (error) throw new Error(error.message.includes('registered') ? 'اسم المستخدم محجوز' : error.message);
    await q(sb.from('profiles').insert({ id: data.user.id, full_name: name, username, role, active: true }));
    toast('تم إنشاء الحساب'); render();
  }));
}

/* ================= الإعدادات ================= */
async function renderSettings() {
  const c = $('.content');
  const admin = can(['admin']);
  const s = S.settings || {};
  c.innerHTML = `
    <div class="page-title">إعدادات العيادة</div>
    <div class="card">
      <div class="field"><label>اسم العيادة</label><input id="s-name" value="${esc(s.clinic_name || '')}" ${admin ? '' : 'disabled'}></div>
      <div class="field"><label>اسم الطبيب</label><input id="s-doctor" value="${esc(s.doctor_name || '')}" ${admin ? '' : 'disabled'}></div>
      <div class="field"><label>التخصص</label><input id="s-spec" value="${esc(s.specialty || '')}" ${admin ? '' : 'disabled'}></div>
      <div class="field"><label>الوصف المختصر</label><textarea id="s-tag" ${admin ? '' : 'disabled'}>${esc(s.tagline || '')}</textarea></div>
      <div class="grid2">
        <div class="field"><label>سعر الكشف</label><input type="number" id="s-fee" value="${num(s.exam_fee)}" ${admin ? '' : 'disabled'}></div>
        <div class="field"><label>العملة</label><input id="s-cur" value="${esc(s.currency || 'ج.م')}" ${admin ? '' : 'disabled'}></div>
      </div>
      <div class="grid2">
        <div class="field"><label>ساعات العمل</label><input id="s-hours" value="${esc(s.work_hours || '')}" ${admin ? '' : 'disabled'}></div>
        <div class="field"><label>أيام العمل</label><input id="s-days" value="${esc(s.work_days || '')}" ${admin ? '' : 'disabled'}></div>
      </div>
      <div class="grid2">
        <div class="field"><label>مدة الدور (دقيقة)</label><input type="number" id="s-slot" value="${num(s.slot_minutes) || 15}" ${admin ? '' : 'disabled'}></div>
        <div class="field"><label>عدد الأدوار في الساعة</label><input id="s-perhour" value="${Math.round(60 / (num(s.slot_minutes) || 15))}" disabled></div>
      </div>
      <div class="field"><label>إظهار الإيراد للدكتور</label>
        <select id="s-rev" ${admin ? '' : 'disabled'}>
          <option value="false" ${s.allow_doctor_revenue ? '' : 'selected'}>لا — الدكتور مش بيشوف الإيراد (الافتراضي)</option>
          <option value="true" ${s.allow_doctor_revenue ? 'selected' : ''}>نعم — الدكتور يشوف الفواتير والإيراد</option>
        </select>
      </div>
      ${admin ? `<button class="btn block" id="s-save">حفظ الإعدادات</button>` : `<div class="small muted">التعديل للمدير بس</div>`}
    </div>
    <div class="card">
      <div class="card-title">لينك الحجز للمرضى</div>
      <div class="small muted" style="margin-bottom:8px">ابعت اللينك ده للمرضى يحجزوا من البيت — من غير ما ينزلوا العيادة.</div>
      <input id="book-url" readonly value="${location.origin}/clinic/book/" style="width:100%;border:1.5px solid var(--line);border-radius:12px;padding:10px;font-size:12.5px;background:#fbfdfd;direction:ltr;text-align:left">      <div class="row" style="margin-top:8px">
        <button class="btn ghost grow sm" id="book-copy">نسخ اللينك</button>
        <button class="btn grow sm" id="book-wa">مشاركة واتساب</button>
      </div>
    </div>
    ${admin ? `<div class="card">
      <div class="card-title">العيادات</div>
      <div class="small muted" style="margin-bottom:8px">كل عيادة معزولة تمامًا: مرضى ومواعيد وفواتير ومستخدمين وإعدادات لوحدها.</div>
      <div id="cl-list"><div class="small muted">جاري التحميل…</div></div>
      <div class="field" style="margin-top:10px"><label>عيادة جديدة</label><input id="cl-name" placeholder="اسم العيادة"></div>
      <div class="field"><label>تليفون</label><input id="cl-phone" placeholder="01xxxxxxxxx"></div>
      <button class="btn block" id="cl-add">+ إنشاء عيادة</button>
    </div>` : ''}
    <div class="card">
      <div class="card-title">النسخ الاحتياطي والبيانات</div>      <button class="btn ghost block" id="s-export">تصدير نسخة من البيانات (JSON)</button>

    </div>`;
  $('#s-save')?.addEventListener('click', guard(async () => {
    await q(sb.from('settings').update({
      clinic_name: $('#s-name').value.trim(), doctor_name: $('#s-doctor').value.trim(),
      specialty: $('#s-spec').value.trim(), tagline: $('#s-tag').value.trim(),
      exam_fee: num($('#s-fee').value), currency: $('#s-cur').value.trim() || 'ج.م',
      work_hours: $('#s-hours').value.trim(), work_days: $('#s-days').value.trim(),
      allow_doctor_revenue: $('#s-rev').value === 'true',
      slot_minutes: Math.max(5, num($('#s-slot').value) || 15),
      updated_at: new Date().toISOString()
    }).eq('clinic_id', S.profile.clinic_id));
    S.settings = { ...S.settings, clinic_name: $('#s-name').value.trim(), specialty: $('#s-spec').value.trim() };
    toast('تم حفظ الإعدادات'); render();
  }));
  (async () => {
    try {
      const slug = await q(sb.rpc('my_slug'));
      if (slug && $('#book-url')) $('#book-url').value = `${location.origin}/clinic/book/?c=${slug}`;
    } catch (e) { }
  })();
  $('#book-copy')?.addEventListener('click', guard(async () => {    const url = $('#book-url').value;
    try { await navigator.clipboard.writeText(url); toast('اتنسخ اللينك ✅'); } catch (e) { $('#book-url').select(); toast('حدد اللينك وانسخه'); }
  }));
  $('#book-wa')?.addEventListener('click', () => {
    const url = $('#book-url').value;
    const txt = `احجز ميعادك في ${S.settings?.clinic_name || 'العيادة'} من هنا: ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank');
  });
  if (admin) {
    const paintClinics = async () => {
      const rows = (await q(sb.rpc('list_clinics'))) || [];
      $('#cl-list').innerHTML = rows.map(r => `<div class="item">
        <div class="avatar">🏥</div>
        <div class="grow"><div class="t">${esc(r.name)} ${r.is_mine ? '<span class="chip green">عيادتك</span>' : ''}</div>
        <div class="s">${r.users} مستخدم · ${r.patients} مريض${r.phone ? ' · ' + esc(r.phone) : ''}</div></div>
      </div>`).join('') || '<div class="small muted">مفيش عيادات</div>';
    };
    paintClinics();
    $('#cl-add')?.addEventListener('click', guard(async () => {
      const name = $('#cl-name').value.trim();
      if (!name) return toast('اكتب اسم العيادة');
      await q(sb.rpc('create_clinic', { p_name: name, p_phone: $('#cl-phone').value.trim() }));
      $('#cl-name').value = ''; $('#cl-phone').value = '';
      toast('تم إنشاء العيادة'); paintClinics();
    }));
  }
  $('#s-export').addEventListener('click', guard(async () => {
    const [patients, appts, visits, invoices, payments] = await Promise.all([
      q(sb.from('patients').select('*')), q(sb.from('appointments').select('*')),
      can(['admin', 'doctor']) ? q(sb.from('visits').select('*')) : Promise.resolve([]),
      canMoney() ? q(sb.from('invoices').select('*')) : Promise.resolve([]), canMoney() ? q(sb.from('payments').select('*')) : Promise.resolve([])
    ]);
    const blob = new Blob([JSON.stringify({ clinic: S.settings, patients, appts, visits, invoices, payments }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `shifa-backup-${today()}.json`; a.click();
    toast('تم تنزيل النسخة');
  }));
}

/* ================= الفروع ================= */
async function renderBranches() {
  const c = $('.content');
  const admin = can(['admin']);
  const list = S.branches;
  c.innerHTML = `
    <div class="page-title">الفروع والمواعيد</div>
    <div class="list">
      ${list.map(b => `<div class="card">
        <div class="row"><b class="grow">${esc(b.name)}</b><span class="chip ${b.active ? 'green' : 'grey'}">${b.active ? 'شغال' : 'متوقف'}</span></div>
        <div class="small muted" style="margin-top:4px">${esc(b.address || '')}</div>
        <div class="kv"><span class="k">التليفون</span><span class="v">${esc(b.phone || '—')}</span></div>
        <div class="kv"><span class="k">المواعيد</span><span class="v">${esc(fmtHm(b.hours_from))} - ${esc(fmtHm(b.hours_to))}</span></div>
        <div class="kv"><span class="k">الحجز يفتح</span><span class="v">${esc(fmtHm(b.booking_open || '12:00'))}</span></div>
        <div class="kv"><span class="k">الأيام</span><span class="v">${esc(b.days || '')}</span></div>
        ${admin ? `<button class="btn ghost sm" style="margin-top:8px" data-br="${b.id}">تعديل الفرع</button>` : ''}
      </div>`).join('')}
    </div>
    ${admin ? `<button class="btn block" style="margin-top:12px" id="br-new">+ إضافة فرع</button>` : ''}`;
  $$('[data-br]').forEach(el => el.addEventListener('click', () => branchForm(list.find(b => b.id === el.dataset.br))));
  $('#br-new')?.addEventListener('click', () => branchForm(null));
}

function branchForm(b) {
  openSheet(`<h3>${b ? 'تعديل فرع' : 'فرع جديد'}</h3>
    <div class="field"><label>اسم الفرع</label><input id="b-name" value="${esc(b?.name || '')}" placeholder="عيادة أبوكبير"></div>
    <div class="field"><label>العنوان</label><input id="b-addr" value="${esc(b?.address || '')}"></div>
    <div class="field"><label>التليفون</label><input id="b-phone" value="${esc(b?.phone || '')}" inputmode="tel"></div>
    <div class="grid2">
      <div class="field"><label>من</label><input type="time" id="b-from" value="${esc(b?.hours_from || '16:00')}"></div>
      <div class="field"><label>إلى</label><input type="time" id="b-to" value="${esc(b?.hours_to || '23:00')}"></div>
    </div>
    <div class="field"><label>الأيام</label><input id="b-days" value="${esc(b?.days || 'السبت - الخميس')}"></div>
    <div class="field"><label>الحجز يفتح الساعة</label><input type="time" id="b-open" value="${esc(b?.booking_open || '12:00')}">
      <div class="hint">قبل الوقت ده صفحة الحجز الأونلاين بتقول «الحجز يفتح الساعة كذا».</div></div>
    <button class="btn block" id="b-save">حفظ</button>`);
  $('#b-save').addEventListener('click', guard(async () => {
    const payload = { name: $('#b-name').value.trim(), address: $('#b-addr').value.trim(), phone: $('#b-phone').value.trim(), hours_from: $('#b-from').value, hours_to: $('#b-to').value, days: $('#b-days').value.trim(), booking_open: $('#b-open').value || '12:00' };
    if (!payload.name) return toast('اكتب اسم الفرع');
    if (b) await q(sb.from('branches').update(payload).eq('id', b.id));
    else await q(sb.from('branches').insert({ ...payload, sort: (S.branches.at(-1)?.sort || 0) + 1 }));
    S.branches = await q(sb.from('branches').select('*').order('sort'));
    closeSheet(); toast('تم الحفظ'); render();
  }));
}


/* ================= حجز سريع ================= */
function slotList(branch) {
  const out = [];
  const from = (branch?.hours_from || '16:00').split(':').map(Number);
  const to = (branch?.hours_to || '23:00').split(':').map(Number);
  let h = from[0], m = from[1] || 0;
  const endMin = (to[0] === 0 ? 24 : to[0]) * 60 + (to[1] || 0);
  const now = new Date();
  for (let guard = 0; guard < 60; guard++) {
    const mins = h * 60 + m;
    if (mins >= endMin) break;
    const d = new Date(); d.setHours(h, m, 0, 0);
    const past = d.getTime() < now.getTime() - 5 * 60000;
    out.push({ h, m, label: fmtTime(d.toISOString()), past });
    m += 30; if (m >= 60) { h += 1; m -= 60; }
  }
  return out;
}

async function quickBook() {
  const b0 = S.branches.find(b => b.id === S.branch) || S.branches[0];
  openSheet(`
    <h3>⚡ حجز سريع</h3>
    <div class="field"><label>الفرع</label>
      <select id="qb-branch">${S.branches.map(b => `<option value="${b.id}" ${b.id === b0?.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
    </div>
    <div class="card" style="box-shadow:none;background:#eef7f5;margin-bottom:10px;padding:12px">
      <div class="small muted">الدور القادم</div>
      <div class="row" style="margin-top:2px"><div class="grow" style="font-size:20px;font-weight:800;color:var(--brand)" id="qb-slot">—</div>
        <span class="chip gold" id="qb-pos">—</span></div>
    </div>
    <div class="field"><label>اسم المريض</label><input id="qb-name" placeholder="اسم المريض" autocomplete="off"></div>
    <div class="field"><label>التليفون</label><input id="qb-phone" inputmode="tel" placeholder="01xxxxxxxxx"></div>
    <button class="btn block" id="qb-save">احجز الدور ده</button>
    <div class="hint" style="margin-top:6px">النظام بيدّي الدور اللي بعده تلقائيًا — مفيش اختيار أوقات.</div>`);

  const loadNext = async () => {
    const bid = $('#qb-branch').value;
    const { data } = await sb.rpc('next_slot', { p_branch: bid, p_date: today() });
    if (data && data.slot) {
      const [h, m] = data.slot.split(':').map(Number);
      const d = new Date(); d.setHours(h, m, 0, 0);
      $('#qb-slot').textContent = fmtTime(d.toISOString());
      $('#qb-pos').textContent = `الدور ${data.position}`;
    } else {
      $('#qb-slot').textContent = 'مفيش أدوار فاضية النهاردة';
      $('#qb-pos').textContent = '—';
    }
  };
  loadNext();
  $('#qb-branch').addEventListener('change', loadNext);
  $('#qb-save').addEventListener('click', guard(async () => {
    const name = $('#qb-name').value.trim(), phone = $('#qb-phone').value.trim();
    if (!name) return toast('اكتب اسم المريض');
    const { data, error } = await sb.rpc('book_online', { p_branch: $('#qb-branch').value, p_name: name, p_phone: phone, p_date: today() });
    if (error) throw new Error(error.message);
    if (!data?.ok) return toast(data?.error || 'مش قادر أحجز');
    closeSheet();
    const [h, m] = data.slot.split(':').map(Number);
    const d = new Date(); d.setHours(h, m, 0, 0);
    toast(`تم الحجز — الدور ${data.position} الساعة ${fmtTime(d.toISOString())}`, 3200);
    if (S.route === 'appointments') render(); else go('#/appointments');
  }));
}

async function callNext() {
  const start = new Date(today() + 'T00:00:00'), end = addDays(start, 1);
  const rows = await q(sb.from('appointments').select('*, patients(full_name,phone)').gte('scheduled_at', start.toISOString()).lt('scheduled_at', end.toISOString()).in('status', ['arrived', 'exam', 'booked']).order('scheduled_at').limit(1));
  if (!rows.length) return toast('مفيش حد مستني النهاردة');
  const a = rows[0];
  await q(sb.from('appointments').update({ status: 'in' }).eq('id', a.id));
  openSheet(`<h3>🔔 نداء الدور</h3>
    <div class="center" style="font-size:22px;font-weight:800;margin:12px 0 4px">${esc(a.patients?.full_name || '')}</div>
    <div class="center small muted">${fmtTime(a.scheduled_at)} · ${a.patients?.phone || ''}</div>
    <button class="btn block" style="margin-top:16px" onclick="closeSheet();render()">تم — دخل للطبيب</button>`);
  render();
}

/* ================= الوصول والفحص المبدئي ================= */
function triageSheet(a) {
  const v = a.vitals || {};
  openSheet(`
    <h3>الوصول والفحص المبدئي</h3>
    <div class="small muted" style="margin-bottom:10px">${esc(a.patients?.full_name || '')} · ${fmtTime(a.scheduled_at)}</div>
    <div class="grid2">
      <div class="field"><label>الضغط</label><input id="tr-bp" value="${esc(v.bp || '')}" placeholder="120/80"></div>
      <div class="field"><label>النبض</label><input id="tr-pulse" inputmode="numeric" value="${esc(v.pulse || '')}" placeholder="76"></div>
    </div>
    <div class="grid3">
      <div class="field"><label>الحرارة</label><input id="tr-temp" value="${esc(v.temp || '')}" placeholder="37"></div>
      <div class="field"><label>الوزن</label><input id="tr-weight" inputmode="numeric" value="${esc(v.weight || '')}" placeholder="80"></div>
      <div class="field"><label>سكر عشوائي</label><input id="tr-glucose" inputmode="numeric" value="${esc(v.glucose || '')}" placeholder="110"></div>
    </div>
    <div class="field"><label>ملاحظات الفحص</label><textarea id="tr-notes" placeholder="أي ملاحظة للطبيب">${esc(a.triage_notes || '')}</textarea></div>
    <div class="row">
      <button class="btn ghost grow" id="tr-arrive">وصل بس</button>
      <button class="btn grow" id="tr-done">تم الفحص → للطبيب</button>
    </div>`);
  const save = async (status) => {
    const vitals = {
      bp: $('#tr-bp').value.trim(), pulse: $('#tr-pulse').value.trim(),
      temp: $('#tr-temp').value.trim(), weight: $('#tr-weight').value.trim(),
      glucose: $('#tr-glucose').value.trim()
    };
    Object.keys(vitals).forEach(k => { if (!vitals[k]) delete vitals[k]; });
    await q(sb.from('appointments').update({
      status, vitals, triage_at: new Date().toISOString(),
      triage_by: S.profile.id, triage_notes: $('#tr-notes').value.trim()
    }).eq('id', a.id));
    closeSheet(); toast(status === 'exam' ? 'المريض في انتظار الطبيب' : 'تم تسجيل الوصول');
    render();
  };
  $('#tr-arrive').addEventListener('click', guard(() => save('arrived')));
  $('#tr-done').addEventListener('click', guard(() => save('exam')));
}

/* ================= init ================= */
sb.auth.onAuthStateChange((evt, session) => { S.session = session; });
let booted = false;
function startApp() { if (booted) return; booted = true; boot(); }
window.addEventListener('DOMContentLoaded', startApp);
if (document.readyState !== 'loading') startApp();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
