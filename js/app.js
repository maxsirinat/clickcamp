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
    hasCompletedAssessment: false,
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
    simItems: [],
    simPreset: null,
    solar: {
      roofArea: 40,
      daytimePct: 80
    },
    charts: {}
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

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
      const view = document.getElementById(`view-${v}`);
      // Keep the landing page visible behind the centered login/register popup.
      const shouldHide = v === 'landing' ? !['landing', 'auth'].includes(name) : v !== name;
      view.classList.toggle('hidden', shouldHide);
    });
    const isLoggedIn = Boolean(state.user);
    const navLinks = document.getElementById('landing-nav-links');
    if (navLinks) navLinks.classList.toggle('hidden', name !== 'landing');
    document.getElementById('btn-go-login').classList.toggle('hidden', isLoggedIn || name === 'auth');
    document.getElementById('user-pill').classList.toggle('hidden', !isLoggedIn);
    document.getElementById('btn-logout').classList.toggle('hidden', !isLoggedIn);
    document.getElementById('btn-edit-assessment').classList.toggle('hidden', !isLoggedIn || name !== 'dashboard');
    const viewHouseholdBtn = document.getElementById('btn-view-household');
    if (viewHouseholdBtn) {
      viewHouseholdBtn.classList.toggle('hidden', !isLoggedIn || !state.hasCompletedAssessment || name !== 'landing');
    }
    document.body.classList.remove('menu-open');
    window.scrollTo({ top: 0 });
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
    if (window.Chart) {
      window.Chart.defaults.font.family = "'Inter Tight', 'Noto Sans Thai', system-ui, sans-serif";
      window.Chart.defaults.color = '#5b4a3f';
      window.Chart.defaults.animation.duration = 280;
    }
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
        state.hasCompletedAssessment = false;
        state.lastResult = null;
        state.configuredItems = [];
        showView('landing');
      }
    });
  }

  function bindEvents() {
    // Close the login/register popup using a capture listener for reliable tap handling.
    document.addEventListener('click', (event) => {
      const closeButton = event.target.closest('#btn-close-auth');
      if (!closeButton) return;
      event.preventDefault();
      event.stopPropagation();
      showView('landing');
    }, true);

    // Also allow closing the login/register popup with the Escape key.
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !document.getElementById('view-auth').classList.contains('hidden')) {
        showView('landing');
      }
    });

    // Brand logo always returns to the home (landing) page from every view.
    document.getElementById('brand-home').addEventListener('click', (event) => {
      event.preventDefault();
      showView('landing');
    });

    // Landing page buttons
    document.getElementById('btn-go-login').addEventListener('click', () => showView('auth'));
    document.getElementById('btn-view-household').addEventListener('click', () => {
      if (!state.user || !state.hasCompletedAssessment || !state.lastResult) return;
      renderDashboard();
      showView('dashboard');
    });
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

    // What-If Simulator preset buttons & apply
    document.querySelectorAll('[data-sim-preset]').forEach(btn => {
      btn.addEventListener('click', () => applySimPreset(btn.dataset.simPreset));
    });
    const applyBtn = document.getElementById('btn-sim-apply');
    if (applyBtn) {
      applyBtn.addEventListener('click', applySimToHousehold);
    }

    // Solar Rooftop ROI sliders
    const solarAreaSlider = document.getElementById('solar-area-slider');
    const solarDaySlider = document.getElementById('solar-daytime-slider');
    if (solarAreaSlider) {
      solarAreaSlider.addEventListener('input', (e) => {
        state.solar.roofArea = Number(e.target.value);
        updateSolarUI();
      });
    }
    if (solarDaySlider) {
      solarDaySlider.addEventListener('input', (e) => {
        state.solar.daytimePct = Number(e.target.value);
        updateSolarUI();
      });
    }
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
    state.hasCompletedAssessment = false;
    state.lastResult = null;
    state.configuredItems = [];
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
          state.hasCompletedAssessment = true;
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
    state.hasCompletedAssessment = true;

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
          backgroundColor: '#d4612f',
          borderRadius: 8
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
          backgroundColor: ['#3b2116', '#e2875c'],
          borderWidth: 0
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
          backgroundColor: '#6b9666',
          borderRadius: 8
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
            backgroundColor: ['#b84a32', '#527c4d'],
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
            backgroundColor: ['#c97b42', '#3b2116'],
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

    initSimulator();
    initSolarSection();
  }

  // ===== Solar Rooftop ROI & Break-Even Calculator (agents.js) =====
  function getDefaultRoofArea(homeType) {
    if (homeType === 'บ้านเดี่ยว') return 40;
    if (homeType === 'ร้านค้าห้องแถว') return 35;
    if (homeType === 'ทาวน์เฮาส์') return 25;
    return 10; // คอนโด / หอพัก
  }

  function initSolarSection() {
    if (!document.getElementById('solar-roi-section') || !window.ClickCampAgents) return;
    state.solar.roofArea = getDefaultRoofArea(state.household.home_type);
    const areaSlider = document.getElementById('solar-area-slider');
    const daySlider = document.getElementById('solar-daytime-slider');
    if (areaSlider) areaSlider.value = state.solar.roofArea;
    if (daySlider) daySlider.value = state.solar.daytimePct;
    updateSolarUI();
  }

  function updateSolarUI() {
    const r = state.lastResult;
    if (!r || !window.ClickCampAgents) return;

    const area = Number(state.solar.roofArea || 0);
    const daytimePct = Number(state.solar.daytimePct || 80);
    const daytimeFactor = daytimePct / 100;

    const solar = window.ClickCampAgents.greenEnergyAgent(area, r.monthlyKwh, state.household.region);
    const maxKwByRoof = area / cfg.SOLAR_SQM_PER_KW;

    document.getElementById('solar-area-val').textContent = `${fmt(area, 0)} ตร.ม.`;
    document.getElementById('solar-area-hint').textContent =
      `รองรับแผงโซลาร์ได้สูงสุด ~${fmt(maxKwByRoof, 1)} kWp (ใช้ ~${cfg.SOLAR_SQM_PER_KW} ตร.ม./kWp)`;
    document.getElementById('solar-daytime-val').textContent = `${fmt(daytimePct, 0)}%`;
    document.getElementById('solar-sun-badge').textContent =
      `${state.household.region || 'ค่าเฉลี่ยไทย'} · แดดเฉลี่ย ${fmt(solar.sunHours, 1)} ชม./วัน`;

    const noticeEl = document.getElementById('solar-notice');
    const bodyEl = document.getElementById('solar-result-body');

    if (solar.usableKw < 1.5) {
      noticeEl.classList.remove('hidden');
      bodyEl.classList.add('hidden');
      const isSmallHome = state.household.home_type === 'คอนโด' || state.household.home_type === 'หอพัก';
      noticeEl.innerHTML = isSmallHome
        ? `ℹ️ ประเภทบ้าน <strong>${escapeHtml(state.household.home_type)}</strong> มักไม่มีพื้นที่หลังคาส่วนตัวสำหรับติดตั้งโซลาร์เซลล์ขนาดมาตรฐาน (≥ 1.5 kWp / ~10 ตร.ม.) แนะนำลองใช้ <strong>What-If Simulator</strong> ด้านบนเพื่อลดค่าไฟแทน หรือเลื่อนพื้นที่หลังคาด้านบนเพื่อทดลองคำนวณสำหรับบ้านพักอาศัย`
        : `ℹ️ พื้นที่หลังคาว่าง (${fmt(area, 0)} ตร.ม.) ยังไม่เพียงพอสำหรับโซลาร์เซลล์ขนาดมาตรฐาน (ต้องมีอย่างน้อย ~10 ตร.ม. สำหรับระบบ 1.5 kWp) ลองเลื่อนเพิ่มพื้นที่หลังคาเพื่อดูจุดคืนทุน`;
      return;
    }

    noticeEl.classList.add('hidden');
    bodyEl.classList.remove('hidden');

    // Scale annual bill savings & CO2 offset by daytime self-consumption ratio
    const effectiveYearlyGen = solar.estYearlyGenKwh * daytimeFactor;
    const effectiveYearlySaving = effectiveYearlyGen * state.pricePerKwh;
    const effectivePayback = effectiveYearlySaving > 0 ? solar.estCostThb / effectiveYearlySaving : 0;
    const effectiveYearlyCo2 = effectiveYearlyGen * state.emissionFactor;
    const net25Years = (effectiveYearlySaving * 25) - solar.estCostThb;

    document.getElementById('solar-kw').textContent = fmt(solar.usableKw, 1);
    document.getElementById('solar-gen').textContent = `ผลิตไฟ ~${fmt(solar.estMonthlyGenKwh, 0)} kWh/เดือน`;
    document.getElementById('solar-cost').textContent = fmt(solar.estCostThb, 0);
    document.getElementById('solar-payback').textContent = fmt(effectivePayback, 1);
    document.getElementById('solar-save-yr').textContent = `ประหยัด ~${fmt(effectiveYearlySaving, 0)} บาท/ปี`;
    document.getElementById('solar-net25').textContent = (net25Years >= 0 ? '+' : '') + fmt(net25Years, 0);
    document.getElementById('solar-net25').parentElement.className =
      net25Years >= 0 ? 'solar-kpi-val sim-val-good' : 'solar-kpi-val sim-val-warn';
    const eqTrees = effectiveYearlyCo2 / 10;
    document.getElementById('solar-co2').textContent = `ลด CO₂ ~${fmt(effectiveYearlyCo2, 0)} kg/ปี (~ปลูกต้นไม้ ${fmt(eqTrees, 0)} ต้น)`;

    // Build 0..25 year cumulative cashflow series
    const labels = [];
    const cashflow = [];
    for (let yr = 0; yr <= 25; yr++) {
      labels.push(yr === 0 ? 'เริ่มติด' : `ปี ${yr}`);
      cashflow.push(Math.round(-solar.estCostThb + (yr * effectiveYearlySaving)));
    }

    const canvas = document.getElementById('chart-solar-breakeven');
    if (!canvas) return;

    if (state.charts.solarBreakEven) {
      state.charts.solarBreakEven.data.labels = labels;
      state.charts.solarBreakEven.data.datasets[0].data = cashflow;
      state.charts.solarBreakEven.update('none');
      return;
    }

    state.charts.solarBreakEven = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [{
          label: 'กระแสเงินสดสะสม (บาท)',
          data: cashflow,
          borderWidth: 2.5,
          pointRadius: 2.5,
          pointHoverRadius: 5,
          tension: 0.15,
          fill: {
            target: 'origin',
            above: 'rgba(82, 124, 77, 0.16)',
            below: 'rgba(184, 74, 50, 0.14)'
          },
          segment: {
            borderColor: ctx => (ctx.p1.parsed.y >= 0 ? '#527c4d' : '#b84a32')
          },
          pointBackgroundColor: ctx => (ctx.parsed?.y >= 0 ? '#527c4d' : '#b84a32'),
          pointBorderColor: '#fff',
          pointBorderWidth: 1
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const v = Number(ctx.parsed.y || 0);
                return v >= 0
                  ? ` กำไรสะสม: +${fmt(v, 0)} บาท`
                  : ` คงค้างคืนทุน: ${fmt(v, 0)} บาท`;
              }
            }
          }
        },
        scales: {
          y: {
            grid: {
              color: (ctx) => (ctx.tick?.value === 0 ? '#2a1a12' : 'rgba(42, 26, 18, 0.08)'),
              lineWidth: (ctx) => (ctx.tick?.value === 0 ? 1.5 : 1)
            },
            ticks: {
              callback: (v) => {
                const num = Number(v);
                if (Math.abs(num) >= 1000) return `${fmt(num / 1000, 0)}k ฿`;
                return `${fmt(num, 0)} ฿`;
              }
            }
          },
          x: {
            ticks: { maxTicksLimit: 10 }
          }
        }
      }
    });
  }

  // ===== What-If Energy & Carbon Simulator =====
  function initSimulator() {
    const r = state.lastResult;
    const controlsEl = document.getElementById('sim-controls-list');
    if (!r || !controlsEl) return;

    // Pick top 5 highest-consuming appliances with non-zero usage (or fallback to top 5)
    const candidates = r.breakdown.filter(b => b.monthlyKwh > 0).slice(0, 5);
    const list = candidates.length > 0 ? candidates : r.breakdown.slice(0, 5);

    state.simPreset = null;
    state.simItems = list.map(b => {
      const bestAlt = window.ClickCampCalc.findBestAlternative(b, state.carbonFactors);
      return {
        uid: b.uid,
        appliance_th: b.appliance_th,
        quantity: Number(b.quantity || 1),
        orig_option: b.option,
        orig_watt_each: Number(b.watt_each || 0),
        orig_weekday_hours: Number(b.weekday_hours || 0),
        orig_holiday_hours: Number(b.holiday_hours || 0),
        orig_monthly_cost: Number(b.monthlyCostThb || 0),
        option: b.option,
        watt_each: Number(b.watt_each || 0),
        weekday_hours: Number(b.weekday_hours || 0),
        holiday_hours: Number(b.holiday_hours || 0),
        bestAlt: bestAlt ? { option: bestAlt.option, watt: Number(bestAlt.watt) } : null,
        useBetterAlt: false
      };
    });

    renderSimulatorControls();
    updateSimulatorUI();
  }

  function renderSimulatorControls() {
    const controlsEl = document.getElementById('sim-controls-list');
    if (!controlsEl) return;

    if (!state.simItems.length) {
      controlsEl.innerHTML = '<p style="color:var(--text-muted); font-size:13px;">ยังไม่มีอุปกรณ์สำหรับจำลอง</p>';
      return;
    }

    controlsEl.innerHTML = state.simItems.map((it, idx) => `
      <div class="sim-item" id="sim-item-${idx}">
        <div class="sim-item-head">
          <div class="sim-item-title">
            ${ICONS[it.appliance_th] || '🔌'} ${escapeHtml(it.appliance_th)} × ${it.quantity}
            <span class="sim-item-meta" id="sim-meta-${idx}">(${escapeHtml(it.option)} · ${fmt(it.watt_each, 0)} W)</span>
          </div>
          <span class="badge badge-est" id="sim-delta-${idx}">เท่าเดิม</span>
        </div>
        <div class="sim-sliders">
          <div class="sim-slider-group">
            <label>
              <span>📅 วันธรรมดา (${state.household.weekdays_per_week} วัน/สัปดาห์)</span>
              <strong id="sim-wd-val-${idx}">${fmt(it.weekday_hours, it.weekday_hours % 1 === 0 ? 0 : 1)} ชม./วัน</strong>
            </label>
            <input type="range" class="sim-slider" data-sim-idx="${idx}" data-sim-field="weekday_hours" min="0" max="24" step="0.5" value="${it.weekday_hours}" />
          </div>
          <div class="sim-slider-group">
            <label>
              <span>🌴 วันหยุด (${state.household.holidays_per_week} วัน/สัปดาห์)</span>
              <strong id="sim-hd-val-${idx}">${fmt(it.holiday_hours, it.holiday_hours % 1 === 0 ? 0 : 1)} ชม./วัน</strong>
            </label>
            <input type="range" class="sim-slider" data-sim-idx="${idx}" data-sim-field="holiday_hours" min="0" max="24" step="0.5" value="${it.holiday_hours}" />
          </div>
        </div>
        ${it.bestAlt ? `
          <label class="sim-alt-toggle">
            <input type="checkbox" data-sim-alt-idx="${idx}" ${it.useBetterAlt ? 'checked' : ''} />
            <span>⚡ สลับเป็นรุ่นประหยัดกว่า: "${escapeHtml(it.bestAlt.option)}" (${fmt(it.bestAlt.watt, 0)} W เทียบกับ ${fmt(it.orig_watt_each, 0)} W)</span>
          </label>
        ` : ''}
      </div>
    `).join('');

    controlsEl.querySelectorAll('.sim-slider').forEach(slider => {
      slider.addEventListener('input', (e) => {
        const idx = Number(e.target.dataset.simIdx);
        const field = e.target.dataset.simField;
        state.simItems[idx][field] = Number(e.target.value);
        state.simPreset = null;
        updateSimulatorUI();
      });
    });

    controlsEl.querySelectorAll('[data-sim-alt-idx]').forEach(chk => {
      chk.addEventListener('change', (e) => {
        const idx = Number(e.target.dataset.simAltIdx);
        const it = state.simItems[idx];
        it.useBetterAlt = e.target.checked;
        if (it.useBetterAlt && it.bestAlt) {
          it.option = it.bestAlt.option;
          it.watt_each = it.bestAlt.watt;
        } else {
          it.option = it.orig_option;
          it.watt_each = it.orig_watt_each;
        }
        state.simPreset = null;
        updateSimulatorUI();
      });
    });
  }

  function buildSimulatedAppliances() {
    const overrides = new Map(state.simItems.map(it => [it.uid, it]));
    return state.configuredItems.map(orig => {
      const ov = overrides.get(orig.uid);
      if (!ov) return orig;
      return {
        ...orig,
        option: ov.option,
        watt_each: ov.watt_each,
        weekday_hours: ov.weekday_hours,
        holiday_hours: ov.holiday_hours
      };
    });
  }

  function hasSimChanges() {
    return state.simItems.some(it =>
      it.useBetterAlt ||
      it.weekday_hours !== it.orig_weekday_hours ||
      it.holiday_hours !== it.orig_holiday_hours
    );
  }

  function updateSimulatorUI() {
    const base = state.lastResult;
    if (!base) return;

    const simApps = buildSimulatedAppliances();
    const simRes = window.ClickCampCalc.calculateHousehold(
      state.household, simApps, state.emissionFactor, state.pricePerKwh, state.refHouseholds
    );

    const diffCost = base.monthlyCostThb - simRes.monthlyCostThb; // positive = saved
    const diffCo2 = base.monthlyCo2Kg - simRes.monthlyCo2Kg;     // positive = saved
    const diffKwh = base.monthlyKwh - simRes.monthlyKwh;
    const pctCost = base.monthlyCostThb > 0 ? (diffCost / base.monthlyCostThb) * 100 : 0;
    const pctCo2 = base.monthlyCo2Kg > 0 ? (diffCo2 / base.monthlyCo2Kg) * 100 : 0;
    const changed = hasSimChanges();

    // Update preset button active states
    document.querySelectorAll('[data-sim-preset]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.simPreset === state.simPreset);
    });

    // Enable/disable apply button
    const applyBtn = document.getElementById('btn-sim-apply');
    if (applyBtn) applyBtn.disabled = !changed;

    // Status pill & transition note
    const pill = document.getElementById('sim-status-pill');
    const note = document.getElementById('sim-status-note');
    const levelLabel = { GOOD: 'ดีมาก', MODERATE: 'ปานกลาง', HIGH: 'ใช้ไฟสูง' };
    if (pill) {
      pill.className = `sim-status-pill ${simRes.statusLevel}`;
      pill.textContent = `${simRes.statusEmoji} ${levelLabel[simRes.statusLevel] || simRes.statusLevel}`;
    }
    if (note) {
      if (!changed) {
        note.textContent = 'ลองเลื่อนแถบด้านล่างหรือกดปุ่มเป้าหมาย เพื่อจำลองการประหยัด';
      } else if (simRes.statusLevel !== base.statusLevel) {
        note.textContent = `สถานะบ้านเปลี่ยนจาก ${base.statusEmoji} ${levelLabel[base.statusLevel]} → ${simRes.statusEmoji} ${levelLabel[simRes.statusLevel]}!`;
      } else if (diffCost > 0.5) {
        note.textContent = `ช่วยลดค่าไฟได้ประมาณ ${fmt(pctCost, 0)}% ต่อเดือน`;
      } else if (diffCost < -0.5) {
        note.textContent = `ค่าไฟเพิ่มขึ้นประมาณ ${fmt(Math.abs(pctCost), 0)}% ต่อเดือน`;
      } else {
        note.textContent = 'แทบไม่เปลี่ยนแปลงจากค่าปัจจุบัน';
      }
    }

    // KPI boxes
    document.getElementById('sim-after-cost').textContent = fmt(simRes.monthlyCostThb, 0);
    document.getElementById('sim-after-co2').textContent = fmt(simRes.monthlyCo2Kg, 1);

    const diffCostEl = document.getElementById('sim-diff-cost');
    const diffCo2El = document.getElementById('sim-diff-co2');
    const saveYearEl = document.getElementById('sim-save-year');
    const diffKwhEl = document.getElementById('sim-diff-kwh');

    if (diffCost > 0.5) {
      diffCostEl.textContent = `ประหยัด ${fmt(diffCost, 0)} บาท/เดือน (-${fmt(pctCost, 0)}%)`;
      diffCostEl.className = 'sim-kpi-sub good';
      diffCo2El.textContent = `ลดได้ ${fmt(diffCo2, 1)} kgCO₂e/เดือน (-${fmt(pctCo2, 0)}%)`;
      diffCo2El.className = 'sim-kpi-sub good';
      saveYearEl.textContent = `+${fmt(diffCost * 12, 0)}`;
      saveYearEl.parentElement.className = 'sim-kpi-val sim-val-good';
      diffKwhEl.textContent = `ลดไฟได้ ${fmt(diffKwh, 1)} kWh/เดือน`;
      diffKwhEl.className = 'sim-kpi-sub good';
    } else if (diffCost < -0.5) {
      diffCostEl.textContent = `เพิ่มขึ้น +${fmt(Math.abs(diffCost), 0)} บาท/เดือน (+${fmt(Math.abs(pctCost), 0)}%)`;
      diffCostEl.className = 'sim-kpi-sub warn';
      diffCo2El.textContent = `เพิ่มขึ้น +${fmt(Math.abs(diffCo2), 1)} kgCO₂e/เดือน`;
      diffCo2El.className = 'sim-kpi-sub warn';
      saveYearEl.textContent = `-${fmt(Math.abs(diffCost * 12), 0)}`;
      saveYearEl.parentElement.className = 'sim-kpi-val sim-val-warn';
      diffKwhEl.textContent = `ใช้ไฟเพิ่ม ${fmt(Math.abs(diffKwh), 1)} kWh/เดือน`;
      diffKwhEl.className = 'sim-kpi-sub warn';
    } else {
      diffCostEl.textContent = 'เท่ากับค่าปัจจุบัน';
      diffCostEl.className = 'sim-kpi-sub';
      diffCo2El.textContent = 'เท่ากับค่าปัจจุบัน';
      diffCo2El.className = 'sim-kpi-sub';
      saveYearEl.textContent = '0';
      saveYearEl.parentElement.className = 'sim-kpi-val';
      diffKwhEl.textContent = '0 kWh/เดือน';
      diffKwhEl.className = 'sim-kpi-sub';
    }

    // Smooth CSS live comparison bars
    const maxCost = Math.max(base.monthlyCostThb, simRes.monthlyCostThb, 1);
    const nowBar = document.getElementById('sim-bar-cost-now');
    const simBar = document.getElementById('sim-bar-cost-sim');
    nowBar.style.width = `${Math.max(2, (base.monthlyCostThb / maxCost) * 100)}%`;
    simBar.style.width = `${Math.max(2, (simRes.monthlyCostThb / maxCost) * 100)}%`;
    simBar.className = `sim-bar-fill fill-sim ${diffCost > 0.5 ? 'saved' : diffCost < -0.5 ? 'higher' : ''}`;
    document.getElementById('sim-bar-cost-now-num').textContent = `${fmt(base.monthlyCostThb, 0)} ฿`;
    document.getElementById('sim-bar-cost-sim-num').textContent = `${fmt(simRes.monthlyCostThb, 0)} ฿`;

    // Carbon Story Visualizer (shows SAVINGS when reduced, otherwise current footprint)
    const storyTitle = document.getElementById('sim-story-title');
    const storyGrid = document.getElementById('sim-story-grid');
    const isSaving = diffCo2 > 0.1;
    const targetCo2 = isSaving ? diffCo2 : simRes.monthlyCo2Kg;
    const eq = window.ClickCampCalc.getCarbonEquivalents(targetCo2, state.emissionFactor);
    if (storyTitle) {
      storyTitle.textContent = isSaving
        ? `🎉 คาร์บอนที่ลดได้ (${fmt(diffCo2, 1)} kgCO₂e/เดือน) เทียบเท่ากับ:`
        : `🌍 การปล่อยคาร์บอนของบ้านคุณ (${fmt(simRes.monthlyCo2Kg, 1)} kgCO₂e/เดือน) เทียบเท่ากับ:`;
    }
    if (storyGrid) {
      storyGrid.innerHTML = `
        <div class="sim-story-item">
          <span class="sim-story-icon">🌳</span>
          <div>
            <div class="sim-story-num">${fmt(eq.treesPerYear, 1)} ต้น/ปี</div>
            <div class="sim-story-desc">${isSaving ? 'ช่วยดูดซับ CO₂ ได้เท่าปลูกต้นไม้' : 'ต้องปลูกต้นไม้เพื่อดูดซับ'}</div>
          </div>
        </div>
        <div class="sim-story-item">
          <span class="sim-story-icon">🚗</span>
          <div>
            <div class="sim-story-num">${fmt(eq.carKmPerMonth, 0)} กม./เดือน</div>
            <div class="sim-story-desc">${isSaving ? 'เทียบเท่างดขับรถยนต์น้ำมัน' : 'เทียบเท่าการขับรถยนต์น้ำมัน'}</div>
          </div>
        </div>
        <div class="sim-story-item">
          <span class="sim-story-icon">📱</span>
          <div>
            <div class="sim-story-num">${fmt(eq.phoneChargesPerMonth, 0)} ครั้ง/เดือน</div>
            <div class="sim-story-desc">${isSaving ? 'พลังงานเทียบเท่าชาร์จมือถือ' : 'เทียบเท่าชาร์จสมาร์ทโฟนเต็ม'}</div>
          </div>
        </div>
      `;
    }

    // Per-item live badges, labels & sync
    const simBreakdownMap = new Map(simRes.breakdown.map(b => [b.uid, b]));
    state.simItems.forEach((it, idx) => {
      const card = document.getElementById(`sim-item-${idx}`);
      const wdLbl = document.getElementById(`sim-wd-val-${idx}`);
      const hdLbl = document.getElementById(`sim-hd-val-${idx}`);
      const meta = document.getElementById(`sim-meta-${idx}`);
      const deltaEl = document.getElementById(`sim-delta-${idx}`);

      if (wdLbl) wdLbl.textContent = `${fmt(it.weekday_hours, it.weekday_hours % 1 === 0 ? 0 : 1)} ชม./วัน`;
      if (hdLbl) hdLbl.textContent = `${fmt(it.holiday_hours, it.holiday_hours % 1 === 0 ? 0 : 1)} ชม./วัน`;
      if (meta) meta.textContent = `(${it.option} · ${fmt(it.watt_each, 0)} W)`;

      const itemChanged =
        it.useBetterAlt ||
        it.weekday_hours !== it.orig_weekday_hours ||
        it.holiday_hours !== it.orig_holiday_hours;
      if (card) card.classList.toggle('modified', itemChanged);

      const sb = simBreakdownMap.get(it.uid);
      const itemDiff = it.orig_monthly_cost - (sb ? sb.monthlyCostThb : it.orig_monthly_cost);
      if (deltaEl) {
        if (itemDiff > 0.5) {
          deltaEl.className = 'badge badge-good';
          deltaEl.textContent = `-${fmt(itemDiff, 0)} บาท/เดือน`;
        } else if (itemDiff < -0.5) {
          deltaEl.className = 'badge badge-high';
          deltaEl.textContent = `+${fmt(Math.abs(itemDiff), 0)} บาท/เดือน`;
        } else {
          deltaEl.className = 'badge badge-est';
          deltaEl.textContent = 'เท่าเดิม';
        }
      }
    });
  }

  function roundHalf(n) {
    return Math.max(0, Math.min(24, Math.round(n * 2) / 2));
  }

  function applySimPreset(mode) {
    if (!state.simItems.length) return;
    state.simPreset = mode === 'reset' ? null : mode;

    // Reset all first
    state.simItems.forEach(it => {
      it.useBetterAlt = false;
      it.option = it.orig_option;
      it.watt_each = it.orig_watt_each;
      it.weekday_hours = it.orig_weekday_hours;
      it.holiday_hours = it.orig_holiday_hours;
    });

    if (mode === 'save15') {
      // Trim hours of top simulated appliances gradually (~20% per item, min 0.5h if originally > 0)
      state.simItems.forEach(it => {
        if (it.orig_weekday_hours > 0) it.weekday_hours = Math.max(0.5, roundHalf(it.orig_weekday_hours * 0.8));
        if (it.orig_holiday_hours > 0) it.holiday_hours = Math.max(0.5, roundHalf(it.orig_holiday_hours * 0.8));
      });
    } else if (mode === 'save30') {
      // Enable lower-watt alternatives where available and reduce hours by ~20%
      state.simItems.forEach(it => {
        if (it.bestAlt) {
          it.useBetterAlt = true;
          it.option = it.bestAlt.option;
          it.watt_each = it.bestAlt.watt;
        }
        if (it.orig_weekday_hours > 0) it.weekday_hours = Math.max(0.5, roundHalf(it.orig_weekday_hours * 0.8));
        if (it.orig_holiday_hours > 0) it.holiday_hours = Math.max(0.5, roundHalf(it.orig_holiday_hours * 0.75));
      });
    } else if (mode === 'eco') {
      // Enable all lower-watt alternatives and trim hours by ~35%
      state.simItems.forEach(it => {
        if (it.bestAlt) {
          it.useBetterAlt = true;
          it.option = it.bestAlt.option;
          it.watt_each = it.bestAlt.watt;
        }
        if (it.orig_weekday_hours > 0) it.weekday_hours = Math.max(0.5, roundHalf(it.orig_weekday_hours * 0.65));
        if (it.orig_holiday_hours > 0) it.holiday_hours = Math.max(0.5, roundHalf(it.orig_holiday_hours * 0.6));
      });
    }

    renderSimulatorControls();
    updateSimulatorUI();
  }

  async function applySimToHousehold() {
    if (!hasSimChanges()) return;
    state.configuredItems = buildSimulatedAppliances();
    await handleCalculateAndSave();
    toast('✓ นำแผนที่จำลองไปใช้และอัปเดตแดชบอร์ดแล้ว');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
