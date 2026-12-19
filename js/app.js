// CLICKCAMP v2 Application Logic (Thai UI + Supabase Auth + 4-Step Assessment + Dashboard)
(function () {
  const cfg = window.CLICKCAMP_CONFIG;
  const supabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  const TIME_OPTIONS = window.ClickCampCalc.buildTimeOptions();

  const ICONS = {
    'เครื่องปรับอากาศ': '❄️',
    'ตู้เย็น (2 ประตู)': '🧊',
    'พัดลม': '🌀',
    'หลอดไฟ': '💡',
    'โทรทัศน์': '📺',
    'เครื่องซักผ้า': '🧺',
    'เครื่องทำน้ำอุ่น': '🚿',
    'หม้อหุงข้าว': '🍚',
    'ไมโครเวฟ': '📡',
    'เตารีด': '👔',
    'กาต้มน้ำไฟฟ้า': '🫖',
    'กระติกน้ำร้อน': '☕',
    'เครื่องทำน้ำร้อนน้ำเย็น': '💧',
    'เตาไฟฟ้าแบบเหนี่ยวนำ': '🍳',
    'กระทะไฟฟ้า': '🥘',
    'เครื่องปั๊มน้ำ': '🔧',
    'เครื่องฟอกอากาศ': '🍃'
  };

  const state = {
    authMode: 'login',
    user: null,
    carbonFactors: [],
    refHouseholds: [],
    emissionFactor: cfg.EMISSION_FACTOR_KWH,
    pricePerKwh: cfg.ELECTRICITY_PRICE_THB,
    categories: [], // [{ name, options: [] }]
    selectedCategories: new Set(),
    configuredItems: [], // [{ uid, appliance_th, option, watt_each, quantity, weekday_hours, holiday_hours }]
    household: {
      home_type: 'บ้านเดี่ยว',
      residents: 3,
      region: 'กรุงเทพฯ',
      weekdays_per_week: 5,
      holidays_per_week: 2
    },
    lastResult: null,
    charts: {}
  };

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 3200);
  }

  function fmt(n, d = 0) {
    return Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function showView(name) {
    ['landing', 'auth', 'wizard', 'dashboard'].forEach(v => {
      document.getElementById(`view-${v}`).classList.toggle('hidden', v !== name);
    });
    const isLoggedIn = Boolean(state.user);
    document.getElementById('btn-go-login').classList.toggle('hidden', isLoggedIn || name === 'auth');
    document.getElementById('user-pill').classList.toggle('hidden', !isLoggedIn);
    document.getElementById('btn-logout').classList.toggle('hidden', !isLoggedIn);
    document.getElementById('btn-edit-assessment').classList.toggle('hidden', !isLoggedIn || name !== 'dashboard');
  }

  function goToStep(stepNum) {
    document.querySelectorAll('.wizard-step').forEach((el, idx) => {
      el.classList.toggle('hidden', idx + 1 !== stepNum);
    });
    document.querySelectorAll('.step-item').forEach(el => {
      const s = Number(el.dataset.step);
      el.classList.toggle('active', s === stepNum);
      el.classList.toggle('done', s < stepNum);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function destroyChart(id) {
    if (state.charts[id]) {
      state.charts[id].destroy();
      delete state.charts[id];
    }
  }

  async function init() {
    bindEvents();
    await loadReferenceData();

    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      await onSignedIn(session.user);
    } else {
      showView('landing');
    }

    supabase.auth.onAuthStateChange(async (_event, session) => {
      if (session?.user && (!state.user || state.user.id !== session.user.id)) {
        await onSignedIn(session.user);
      } else if (!session) {
        state.user = null;
        showView('landing');
      }
    });
  }

  function bindEvents() {
    // Landing page buttons
    document.getElementById('btn-go-login').addEventListener('click', () => showView('auth'));
    document.getElementById('btn-start-quiz').addEventListener('click', () => {
      if (state.user) {
        showView('wizard');
        goToStep(1);
      } else {
        showView('auth');
      }
    });

    // Auth tabs
    document.querySelectorAll('.auth-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        state.authMode = tab.dataset.auth;
        document.querySelectorAll('.auth-tab').forEach(t => t.classList.toggle('active', t === tab));
        document.getElementById('group-fullname').classList.toggle('hidden', state.authMode !== 'register');
        document.getElementById('auth-submit-btn').textContent = state.authMode === 'register' ? 'สมัครสมาชิก' : 'เข้าสู่ระบบ';
      });
    });

    document.getElementById('auth-form').addEventListener('submit', handleAuthSubmit);
    document.getElementById('btn-logout').addEventListener('click', async () => {
      await supabase.auth.signOut();
      toast('ออกจากระบบเรียบร้อย');
    });
    document.getElementById('btn-edit-assessment').addEventListener('click', () => {
      showView('wizard');
      goToStep(1);
    });

    // Step 4 day counter
    const updateDays = () => {
      const wd = Number(document.getElementById('hh-weekdays').value || 0);
      const hd = Number(document.getElementById('hh-holidays').value || 0);
      state.household.weekdays_per_week = wd;
      state.household.holidays_per_week = hd;
      document.getElementById('total-days-week').textContent = wd + hd;
      document.querySelectorAll('.wd-days-label').forEach(el => { el.textContent = wd; });
      document.querySelectorAll('.hd-days-label').forEach(el => { el.textContent = hd; });
    };
    document.getElementById('hh-weekdays').addEventListener('input', updateDays);
    document.getElementById('hh-holidays').addEventListener('input', updateDays);

    // Wizard navigation
    document.getElementById('to-step-2').addEventListener('click', () => {
      state.household = {
        ...state.household,
        home_type: document.getElementById('hh-type').value,
        residents: Math.max(1, Number(document.getElementById('hh-residents').value || 1)),
        region: document.getElementById('hh-region').value
      };
      renderStep2();
      goToStep(2);
    });

    document.getElementById('back-to-1').addEventListener('click', () => goToStep(1));
    document.getElementById('to-step-3').addEventListener('click', () => {
      if (state.selectedCategories.size === 0) {
        return toast('กรุณาเลือกเครื่องใช้ไฟฟ้าอย่างน้อย 1 รายการ');
      }
      syncConfiguredItemsFromSelection();
      renderStep3();
      goToStep(3);
    });

    document.getElementById('back-to-2').addEventListener('click', () => goToStep(2));
    document.getElementById('to-step-4').addEventListener('click', () => {
      renderStep4();
      goToStep(4);
    });

    document.getElementById('back-to-3').addEventListener('click', () => goToStep(3));
    document.getElementById('btn-calculate-save').addEventListener('click', handleCalculateAndSave);
  }

  async function loadReferenceData() {
    const [cfRes, hhRes] = await Promise.all([
      supabase.from('carbon_factors').select('*'),
      supabase.from('households').select('*')
    ]);
    state.carbonFactors = cfRes.data || [];
    state.refHouseholds = hhRes.data || [];

    // Extract emission factor & electricity price from DB
    const gridRow = state.carbonFactors.find(r => r.type === 'grid' && Number(r.factor_value) > 0);
    const priceRow = state.carbonFactors.find(r => r.type === 'price' && Number(r.factor_value) > 0);
    if (gridRow) state.emissionFactor = Number(gridRow.factor_value);
    if (priceRow) state.pricePerKwh = Number(priceRow.factor_value);

    // Group electricity appliances by item_th
    const map = new Map();
    state.carbonFactors
      .filter(r => r.type === 'electricity' && Number(r.watt) > 0)
      .forEach(r => {
        if (!map.has(r.item_th)) map.set(r.item_th, []);
        map.get(r.item_th).push(r);
      });
    state.categories = Array.from(map.entries()).map(([name, options]) => ({ name, options }));
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const fullName = document.getElementById('auth-name').value.trim();

    if (state.authMode === 'register') {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName } }
      });
      if (error) return toast('สมัครสมาชิกไม่สำเร็จ: ' + error.message);
      if (data.session?.user) {
        toast('สมัครสมาชิกและเข้าสู่ระบบสำเร็จ!');
        await onSignedIn(data.session.user);
      } else {
        toast('สมัครสมาชิกสำเร็จ! กรุณาตรวจสอบอีเมลเพื่อยืนยันตัวตน');
      }
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) return toast('เข้าสู่ระบบไม่สำเร็จ: ' + error.message);
      toast('เข้าสู่ระบบสำเร็จ');
      await onSignedIn(data.user);
    }
  }

  async function onSignedIn(user) {
    state.user = user;
    document.getElementById('user-pill').textContent = `👤 ${user.user_metadata?.full_name || user.email}`;

    // Try loading existing household assessment from Supabase
    try {
      const { data: hhList, error } = await supabase
        .from('user_households')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1);

      if (!error && hhList && hhList.length > 0) {
        const hh = hhList[0];
        state.household = {
          home_type: hh.home_type,
          residents: hh.residents,
          region: hh.region,
          weekdays_per_week: Number(hh.weekdays_per_week),
          holidays_per_week: Number(hh.holidays_per_week)
        };
        const { data: apps } = await supabase
          .from('user_appliances')
          .select('*')
          .eq('household_id', hh.id);

        if (apps && apps.length > 0) {
          state.configuredItems = apps.map(a => ({
            uid: a.id,
            appliance_th: a.appliance_th,
            option: a.option,
            watt_each: Number(a.watt_each),
            quantity: Number(a.quantity),
            weekday_hours: Number(a.weekday_hours),
            holiday_hours: Number(a.holiday_hours)
          }));
          state.selectedCategories = new Set(apps.map(a => a.appliance_th));
          state.lastResult = window.ClickCampCalc.calculateHousehold(
            state.household, state.configuredItems, state.emissionFactor, state.pricePerKwh, state.refHouseholds
          );
          renderDashboard();
          showView('dashboard');
          return;
        }
      }
    } catch (_e) {
      // Schema v2 may not be applied yet; proceed to wizard
    }

    showView('wizard');
    goToStep(1);
  }

  function renderStep2() {
    const grid = document.getElementById('appliance-catalog-grid');
    grid.innerHTML = state.categories.map(cat => {
      const sel = state.selectedCategories.has(cat.name) ? 'selected' : '';
      return `
        <button type="button" class="chip-card ${sel}" data-cat="${cat.name}">
          <span class="chip-icon">${ICONS[cat.name] || '🔌'}</span>
          <div class="chip-name">${cat.name}</div>
          <div class="chip-count">${cat.options.length} ตัวเลือกในฐานข้อมูล</div>
        </button>
      `;
    }).join('');

    grid.querySelectorAll('.chip-card').forEach(btn => {
      btn.addEventListener('click', () => {
        const name = btn.dataset.cat;
        if (state.selectedCategories.has(name)) {
          state.selectedCategories.delete(name);
          btn.classList.remove('selected');
        } else {
          state.selectedCategories.add(name);
          btn.classList.add('selected');
        }
      });
    });
  }

  function syncConfiguredItemsFromSelection() {
    // Keep existing items for selected categories, add default for newly selected
    state.configuredItems = state.configuredItems.filter(it => state.selectedCategories.has(it.appliance_th));
    for (const name of state.selectedCategories) {
      if (!state.configuredItems.some(it => it.appliance_th === name)) {
        const cat = state.categories.find(c => c.name === name);
        const first = cat?.options[0];
        if (first) {
          state.configuredItems.push({
            uid: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            appliance_th: name,
            option: first.option || 'ค่าเริ่มต้น',
            watt_each: Number(first.watt),
            quantity: 1,
            weekday_hours: Number(first.hours_per_day || 4),
            holiday_hours: Number(first.hours_per_day || 6)
          });
        }
      }
    }
  }

  function renderStep3() {
    const box = document.getElementById('appliance-specs-list');
    box.innerHTML = state.configuredItems.map((item, idx) => {
      const cat = state.categories.find(c => c.name === item.appliance_th);
      const opts = cat?.options || [];
      return `
        <div class="config-card">
          <div class="config-card-head">
            <h4>${ICONS[item.appliance_th] || '🔌'} ${item.appliance_th}</h4>
            <span class="badge badge-est">กำลังไฟ: <strong id="watt-badge-${idx}" style="margin-left:4px;">${fmt(item.watt_each, 0)} W</strong></span>
          </div>
          <div class="form-grid">
            <div class="form-group">
              <label>รุ่น / สเปก (จากฐานข้อมูลจริง)</label>
              <select class="select spec-select" data-idx="${idx}">
                ${opts.map(o => `<option value="${o.option}" data-watt="${o.watt}" ${o.option === item.option ? 'selected' : ''}>${o.option} (${Number(o.watt).toFixed(0)} W)</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>จำนวนเครื่อง</label>
              <input type="number" class="input qty-input" data-idx="${idx}" min="1" max="50" value="${item.quantity}" />
            </div>
          </div>
        </div>
      `;
    }).join('');

    box.querySelectorAll('.spec-select').forEach(sel => {
      sel.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.idx);
        const optEl = e.target.selectedOptions[0];
        state.configuredItems[idx].option = e.target.value;
        state.configuredItems[idx].watt_each = Number(optEl.dataset.watt || 0);
        document.getElementById(`watt-badge-${idx}`).textContent = `${fmt(state.configuredItems[idx].watt_each, 0)} W`;
      });
    });

    box.querySelectorAll('.qty-input').forEach(inp => {
      inp.addEventListener('input', (e) => {
        const idx = Number(e.target.dataset.idx);
        state.configuredItems[idx].quantity = Math.max(1, Number(e.target.value || 1));
      });
    });
  }

  function renderTimeSelect(selectedVal, cls, idx) {
    return `
      <select class="select ${cls}" data-idx="${idx}">
        ${TIME_OPTIONS.map(t => `<option value="${t.value}" ${Number(selectedVal) === t.value ? 'selected' : ''}>${t.label}</option>`).join('')}
      </select>
    `;
  }

  function renderStep4() {
    document.getElementById('hh-weekdays').value = state.household.weekdays_per_week;
    document.getElementById('hh-holidays').value = state.household.holidays_per_week;
    document.getElementById('total-days-week').textContent =
      Number(state.household.weekdays_per_week) + Number(state.household.holidays_per_week);

    const box = document.getElementById('appliance-time-list');
    box.innerHTML = `
      <div class="time-split">
        <div class="time-box">
          <h4 style="color:var(--primary-dark); margin-bottom:10px;">📅 A. รายละเอียดวันธรรมดา (<span class="wd-days-label">${state.household.weekdays_per_week}</span> วัน/สัปดาห์)</h4>
          ${state.configuredItems.map((item, idx) => `
            <div style="margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid var(--border);">
              <div style="font-size:13px; font-weight:700; margin-bottom:4px;">${ICONS[item.appliance_th] || '🔌'} ${item.appliance_th} × ${item.quantity} <span style="font-weight:400; color:var(--text-muted);">(${fmt(item.watt_each, 0)} W)</span></div>
              ${renderTimeSelect(item.weekday_hours, 'wd-select', idx)}
            </div>
          `).join('')}
        </div>
        <div class="time-box">
          <h4 style="color:var(--primary-dark); margin-bottom:10px;">🌴 B. รายละเอียดวันหยุด (<span class="hd-days-label">${state.household.holidays_per_week}</span> วัน/สัปดาห์)</h4>
          ${state.configuredItems.map((item, idx) => `
            <div style="margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid var(--border);">
              <div style="font-size:13px; font-weight:700; margin-bottom:4px;">${ICONS[item.appliance_th] || '🔌'} ${item.appliance_th} × ${item.quantity} <span style="font-weight:400; color:var(--text-muted);">(${fmt(item.watt_each, 0)} W)</span></div>
              ${renderTimeSelect(item.holiday_hours, 'hd-select', idx)}
            </div>
          `).join('')}
        </div>
      </div>
    `;

    box.querySelectorAll('.wd-select').forEach(sel => {
      sel.addEventListener('change', (e) => {
        state.configuredItems[Number(e.target.dataset.idx)].weekday_hours = Number(e.target.value);
      });
    });
    box.querySelectorAll('.hd-select').forEach(sel => {
      sel.addEventListener('change', (e) => {
        state.configuredItems[Number(e.target.dataset.idx)].holiday_hours = Number(e.target.value);
      });
    });
  }

  async function handleCalculateAndSave() {
    state.lastResult = window.ClickCampCalc.calculateHousehold(
      state.household, state.configuredItems, state.emissionFactor, state.pricePerKwh, state.refHouseholds
    );

    // Save to Supabase private tables (if v2_schema_rls.sql is applied)
    try {
      const { data: hh, error: hhErr } = await supabase
        .from('user_households')
        .insert({
          user_id: state.user.id,
          ...state.household
        })
        .select()
        .single();

      if (hhErr) throw hhErr;

      const appRows = state.configuredItems.map(it => ({
        user_id: state.user.id,
        household_id: hh.id,
        appliance_th: it.appliance_th,
        option: it.option,
        quantity: it.quantity,
        watt_each: it.watt_each,
        weekday_hours: it.weekday_hours,
        holiday_hours: it.holiday_hours
      }));
      await supabase.from('user_appliances').insert(appRows);

      await supabase.from('assessment_results').insert({
        user_id: state.user.id,
        household_id: hh.id,
        monthly_kwh: state.lastResult.monthlyKwh,
        yearly_kwh: state.lastResult.yearlyKwh,
        monthly_cost_thb: state.lastResult.monthlyCostThb,
        monthly_co2_kg: state.lastResult.monthlyCo2Kg,
        yearly_co2_kg: state.lastResult.yearlyCo2Kg,
        weekday_monthly_kwh: state.lastResult.weekdayMonthlyKwh,
        holiday_monthly_kwh: state.lastResult.holidayMonthlyKwh,
        status_level: state.lastResult.statusLevel,
        ref_avg_kwh: state.lastResult.refAvgKwh,
        emission_factor: state.emissionFactor,
        price_per_kwh: state.pricePerKwh
      });

      toast('✓ คำนวณและบันทึกข้อมูลลง Supabase เรียบร้อย');
    } catch (err) {
      console.warn('Supabase v2 table save skipped:', err.message);
      toast('คำนวณสำเร็จ (หากต้องการบันทึกถาวร กรุณารัน supabase/v2_schema_rls.sql ใน Supabase)');
    }

    renderDashboard();
    showView('dashboard');
  }

  function renderDashboard() {
    const r = state.lastResult;
    if (!r) return;

    const banner = document.getElementById('status-banner');
    banner.className = `status-banner ${r.statusLevel}`;
    document.getElementById('status-emoji').textContent = r.statusEmoji;
    document.getElementById('status-title').textContent = r.statusTitle;
    document.getElementById('status-message').textContent = r.statusMessage;

    document.getElementById('dash-kwh').textContent = fmt(r.monthlyKwh, 1);
    document.getElementById('dash-kwh-year').textContent = `ทั้งปีประมาณ ${fmt(r.yearlyKwh, 0)} kWh`;
    document.getElementById('dash-cost').textContent = fmt(r.monthlyCostThb, 0);
    document.getElementById('dash-co2').textContent = fmt(r.monthlyCo2Kg, 1);
    document.getElementById('dash-co2-year').textContent = `ทั้งปีประมาณ ${fmt(r.yearlyCo2Kg, 0)} kgCO₂e`;
    document.getElementById('dash-wd').textContent = fmt(r.weekdayMonthlyKwh, 1);
    document.getElementById('dash-hd').textContent = fmt(r.holidayMonthlyKwh, 1);

    // Chart 1: Appliance kWh
    destroyChart('appliances');
    state.charts.appliances = new Chart(document.getElementById('chart-appliances'), {
      type: 'bar',
      data: {
        labels: r.breakdown.map(b => b.appliance_th),
        datasets: [{
          label: 'kWh/เดือน',
          data: r.breakdown.map(b => Number(b.monthlyKwh.toFixed(1))),
          backgroundColor: '#2563eb',
          borderRadius: 6
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });

    // Chart 2: Weekday vs Holiday
    destroyChart('wdhd');
    state.charts.wdhd = new Chart(document.getElementById('chart-weekday-holiday'), {
      type: 'doughnut',
      data: {
        labels: ['วันธรรมดา (kWh/เดือน)', 'วันหยุด (kWh/เดือน)'],
        datasets: [{
          data: [Number(r.weekdayMonthlyKwh.toFixed(1)), Number(r.holidayMonthlyKwh.toFixed(1))],
          backgroundColor: ['#2563eb', '#60a5fa']
        }]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    // Chart 3: Carbon by Appliance
    destroyChart('carbon');
    state.charts.carbon = new Chart(document.getElementById('chart-carbon'), {
      type: 'bar',
      data: {
        labels: r.breakdown.map(b => b.appliance_th),
        datasets: [{
          label: 'kgCO₂e/เดือน',
          data: r.breakdown.map(b => Number(b.monthlyCo2Kg.toFixed(1))),
          backgroundColor: '#16a34a',
          borderRadius: 6
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });

    // Breakdown Table
    document.getElementById('dash-table').innerHTML = `
      <table>
        <thead>
          <tr><th>เครื่องใช้ไฟฟ้า</th><th>สเปก</th><th>จำนวน</th><th>วันธรรมดา</th><th>วันหยุด</th><th>kWh/เดือน</th><th>ค่าไฟ/เดือน (฿)</th><th>CO₂/เดือน (kg)</th></tr>
        </thead>
        <tbody>
          ${r.breakdown.map(b => `
            <tr>
              <td><strong>${b.appliance_th}</strong></td>
              <td>${b.option} (${fmt(b.watt_each, 0)} W)</td>
              <td>${b.quantity}</td>
              <td>${b.weekday_hours} ชม.</td>
              <td>${b.holiday_hours} ชม.</td>
              <td>${fmt(b.monthlyKwh, 1)}</td>
              <td>${fmt(b.monthlyCostThb, 0)}</td>
              <td>${fmt(b.monthlyCo2Kg, 1)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;

    // Recommendations
    const recs = window.ClickCampCalc.generateRecommendations(r, state.carbonFactors);
    const totalSaveMoBaht = Math.min(r.monthlyCostThb, recs.reduce((s, rc) => s + Number(rc.saveMoBaht || 0), 0));
    const totalSaveMoCo2 = Math.min(r.monthlyCo2Kg, recs.reduce((s, rc) => s + Number(rc.saveMoCo2 || 0), 0));
    const afterCost = Math.max(0, r.monthlyCostThb - totalSaveMoBaht);
    const afterCo2 = Math.max(0, r.monthlyCo2Kg - totalSaveMoCo2);
    const savePctCost = r.monthlyCostThb > 0 ? (totalSaveMoBaht / r.monthlyCostThb) * 100 : 0;
    const savePctCo2 = r.monthlyCo2Kg > 0 ? (totalSaveMoCo2 / r.monthlyCo2Kg) * 100 : 0;

    // Impact Summary Box
    const impactBox = document.getElementById('impact-summary-box');
    if (impactBox) {
      impactBox.innerHTML = recs.length ? `
        <div class="grid-2" style="margin-bottom:0;">
          <div style="background:var(--good-bg); border:1.5px solid var(--good-border); border-radius:14px; padding:14px 18px;">
            <div style="font-size:12px; font-weight:700; color:var(--good-text);">📉 คาดว่าจะลดค่าไฟได้ (หลังทำตามคำแนะนำทั้งหมด)</div>
            <div style="font-size:24px; font-weight:800; color:var(--good-text); margin:4px 0;">-${fmt(totalSaveMoBaht, 0)} บาท/เดือน <span style="font-size:14px;">(-${fmt(savePctCost, 0)}%)</span></div>
            <div style="font-size:12px; color:var(--good-text);">จาก ${fmt(r.monthlyCostThb, 0)} → เหลือประมาณ <strong>${fmt(afterCost, 0)} บาท/เดือน</strong></div>
          </div>
          <div style="background:var(--primary-soft); border:1.5px solid var(--primary-border); border-radius:14px; padding:14px 18px;">
            <div style="font-size:12px; font-weight:700; color:var(--primary-dark);">🌱 คาดว่าจะลดการปล่อย CO₂ ได้</div>
            <div style="font-size:24px; font-weight:800; color:var(--primary-dark); margin:4px 0;">-${fmt(totalSaveMoCo2, 1)} kgCO₂e/เดือน <span style="font-size:14px;">(-${fmt(savePctCo2, 0)}%)</span></div>
            <div style="font-size:12px; color:var(--primary-dark);">จาก ${fmt(r.monthlyCo2Kg, 1)} → เหลือประมาณ <strong>${fmt(afterCo2, 1)} kgCO₂e/เดือน</strong></div>
          </div>
        </div>
      ` : '';
    }

    // Before vs After Cost Chart
    destroyChart('baCost');
    const costCanvas = document.getElementById('chart-before-after-cost');
    if (costCanvas) {
      state.charts.baCost = new Chart(costCanvas, {
        type: 'bar',
        data: {
          labels: ['ก่อนปรับปรุง (ปัจจุบัน)', 'หลังปรับปรุง (Est.)'],
          datasets: [{
            label: 'ค่าไฟ (บาท/เดือน)',
            data: [Number(r.monthlyCostThb.toFixed(0)), Number(afterCost.toFixed(0))],
            backgroundColor: ['#dc2626', '#16a34a'],
            borderRadius: 10,
            barThickness: 58
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true } }
        }
      });
    }

    // Before vs After CO2 Chart
    destroyChart('baCo2');
    const co2Canvas = document.getElementById('chart-before-after-co2');
    if (co2Canvas) {
      state.charts.baCo2 = new Chart(co2Canvas, {
        type: 'bar',
        data: {
          labels: ['ก่อนปรับปรุง (ปัจจุบัน)', 'หลังปรับปรุง (Est.)'],
          datasets: [{
            label: 'CO₂ (kgCO₂e/เดือน)',
            data: [Number(r.monthlyCo2Kg.toFixed(1)), Number(afterCo2.toFixed(1))],
            backgroundColor: ['#ea580c', '#2563eb'],
            borderRadius: 10,
            barThickness: 58
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true } }
        }
      });
    }

    document.getElementById('dash-recommendations').innerHTML = recs.length
      ? recs.map(rc => `
        <div class="rec-item">
          <h4>${rc.title}</h4>
          <p><strong>เหตุผล:</strong> ${rc.reason}</p>
          <p><strong>แนวทางแก้ไข:</strong> ${rc.action}</p>
          <div class="rec-metrics">
            <span>⚡ ลดไฟได้ ~${fmt(rc.saveMoKwh, 1)} kWh/เดือน</span>
            <span>💰 ประหยัด ~${fmt(rc.saveMoBaht, 0)} บาท/เดือน</span>
            <span>🌿 ลด CO₂ ~${fmt(rc.saveMoCo2, 1)} kgCO₂e/เดือน</span>
          </div>
        </div>
      `).join('')
      : '<p style="color:var(--text-muted); font-size:13px;">ยังไม่มีคำแนะนำเพิ่มเติมสำหรับข้อมูลชุดนี้</p>';
  }

  document.addEventListener('DOMContentLoaded', init);
})();
