// CLICKCAMP Main Application (HTML/CSS/JS + Supabase + Multi-Agent System)
(function () {
  const cfg = window.CLICKCAMP_CONFIG;
  const supabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

  const state = {
    households: [],
    selectedId: null,
    appliances: [],
    logs: [],
    goals: [],
    plans: [],
    factors: [],
    analysis: null,
    charts: {}
  };

  const PAGE_META = {
    overview: ['ภาพรวมพลังงาน (Overview Dashboard)', 'ติดตามการใช้ไฟ ค่าใช้จ่าย และการปล่อย CO₂ ของอาคาร'],
    analytics: ['วิเคราะห์พลังงาน (Energy Analytics)', 'กราฟเปรียบเทียบการใช้ไฟ และบันทึกข้อมูลจริงลง Supabase'],
    carbon: ['ติดตามคาร์บอน (Carbon Tracking)', 'คำนวณ CO₂ จาก Factor 0.475 kgCO2eq/kWh และตั้งเป้าหมาย'],
    recommendations: ['แผนลดพลังงาน AI (AI Recommendations)', 'ระบบ Multi-Agent 6 ตัววิเคราะห์และจัดลำดับแผนปฏิบัติการ'],
    solar: ['ที่ปรึกษาพลังงานสะอาด (Green Energy Advisor)', 'ประเมินความคุ้มค่าในการติดตั้ง Solar Rooftop'],
    reports: ['รายงานและผลลัพธ์ (Reports & Progress)', 'สรุปแผนที่อนุมัติแล้วและค่า Emission Factor อ้างอิง']
  };

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 2800);
  }

  function fmt(n, d = 0) {
    return Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function navigate(page) {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.page === page));
    document.querySelectorAll('.page-view').forEach(v => v.classList.toggle('active', v.id === `page-${page}`));
    const [title, sub] = PAGE_META[page] || PAGE_META.overview;
    document.getElementById('page-title').textContent = title;
    document.getElementById('page-subtitle').textContent = sub;
    document.getElementById('sidebar').classList.remove('open');
  }

  function destroyChart(id) {
    if (state.charts[id]) {
      state.charts[id].destroy();
      delete state.charts[id];
    }
  }

  function getSelectedHousehold() {
    return state.households.find(h => h.household_id === state.selectedId) || state.households[0];
  }

  async function init() {
    // Bind navigation
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => navigate(btn.dataset.page));
    });
    document.getElementById('menu-toggle').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('open');
    });
    document.getElementById('household-select').addEventListener('change', async (e) => {
      state.selectedId = e.target.value;
      await loadHouseholdData();
    });
    document.getElementById('energy-log-form').addEventListener('submit', handleAddEnergyLog);
    document.getElementById('carbon-goal-form').addEventListener('submit', handleAddCarbonGoal);
    document.getElementById('run-agents-btn').addEventListener('click', handleRunAgents);
    document.getElementById('solar-form').addEventListener('submit', (e) => {
      e.preventDefault();
      renderSolar();
    });

    // Default date to today
    const dateInput = document.querySelector('#energy-log-form input[name="period_date"]');
    if (dateInput) dateInput.valueAsDate = new Date();

    // Load initial data from Supabase
    try {
      const [hhRes, cfRes] = await Promise.all([
        supabase.from('households').select('*').order('household_id'),
        supabase.from('carbon_factors').select('*').limit(40)
      ]);
      if (hhRes.error) throw hhRes.error;
      state.households = hhRes.data || [];
      state.factors = cfRes.data || [];

      const sel = document.getElementById('household-select');
      sel.innerHTML = state.households.map(h =>
        `<option value="${h.household_id}">${h.household_id} · ${h.home_type} (${h.region})</option>`
      ).join('');

      state.selectedId = state.households[0]?.household_id || null;
      if (state.selectedId) {
        await loadHouseholdData();
      }
      renderFactorsTable();
      document.getElementById('db-status').innerHTML = '<span class="status-dot"></span>Supabase Connected';
    } catch (err) {
      console.error(err);
      document.getElementById('db-status').innerHTML = '<span class="status-dot" style="background:#ef4444"></span>Connection Error';
      toast('เชื่อมต่อ Supabase ไม่สำเร็จ: ' + err.message);
    }
  }

  async function loadHouseholdData() {
    if (!state.selectedId) return;
    const [appRes, logRes, goalRes, planRes] = await Promise.all([
      supabase.from('household_appliances').select('*').eq('household_id', state.selectedId).order('kwh_per_month_est', { ascending: false }),
      supabase.from('energy_logs').select('*').eq('household_id', state.selectedId).order('period_date', { ascending: false }),
      supabase.from('carbon_goals').select('*').eq('household_id', state.selectedId).order('created_at', { ascending: false }),
      supabase.from('ai_action_plans').select('*').eq('household_id', state.selectedId).order('est_baht_saving_year', { ascending: false })
    ]);

    state.appliances = appRes.data || [];
    state.logs = logRes.data || [];
    state.goals = goalRes.data || [];
    state.plans = planRes.data || [];

    const hh = getSelectedHousehold();
    state.analysis = window.ClickCampAgents.runOrchestrator(hh, state.appliances, state.logs);

    // Sync solar inputs
    document.getElementById('solar-kwh').value = Math.round(state.analysis.energy.avgKwhMonth);
    document.getElementById('solar-region').value = hh.region in { 'กรุงเทพฯ':1,'ภาคกลาง':1,'ภาคอีสาน':1,'ภาคเหนือ':1,'ภาคตะวันออก':1,'ภาคใต้':1 } ? hh.region : 'ภาคกลาง';
    document.getElementById('solar-area').value = hh.home_type === 'บ้านเดี่ยว' ? 40 : hh.home_type === 'ร้านค้าห้องแถว' ? 35 : hh.home_type === 'ทาวน์เฮาส์' ? 25 : 15;

    renderAll();
  }

  function renderAll() {
    renderOverview();
    renderAnalytics();
    renderCarbon();
    renderRecommendations();
    renderSolar();
    renderReports();
  }

  function renderOverview() {
    const hh = getSelectedHousehold();
    const a = state.analysis;
    if (!hh || !a) return;

    const isActual = a.energy.dataSource === 'actual';
    document.getElementById('data-mode-badge').textContent = isActual ? 'Actual + Sample Data' : 'Sample Data (CSV)';
    document.getElementById('data-mode-badge').className = isActual ? 'badge badge-actual' : 'badge badge-sample';
    document.getElementById('kpi-kwh-badge').textContent = isActual ? 'ข้อมูลจริง' : 'ประมาณการ';
    document.getElementById('kpi-kwh-badge').className = isActual ? 'badge badge-actual' : 'badge badge-sample';

    document.getElementById('kpi-kwh').textContent = fmt(a.energy.avgKwhMonth, 1);
    document.getElementById('kpi-kwh-max').textContent = `สูงสุด: ${fmt(a.energy.maxKwhMonth, 1)} kWh/เดือน`;
    document.getElementById('kpi-cost').textContent = fmt(a.energy.estMonthlyCost, 0);
    document.getElementById('kpi-co2').textContent = fmt(a.carbon.yearlyCo2Kg, 1);

    const totalSaveBaht = a.waste.findings.reduce((s, f) => s + Number(f.est_baht_saving_year || 0), 0);
    const totalSaveCo2 = a.carbon.potentialSavingCo2Kg;
    document.getElementById('kpi-saving').textContent = fmt(totalSaveBaht, 0);
    document.getElementById('kpi-saving-co2').textContent = `ลดได้ ~${fmt(totalSaveCo2, 1)} kgCO2eq/ปี`;

    // Household Summary Table
    document.getElementById('household-summary-box').innerHTML = `
      <table>
        <tbody>
          <tr><th>รหัสอาคาร</th><td><strong>${hh.household_id}</strong></td></tr>
          <tr><th>ประเภทอาคาร</th><td>${hh.home_type}</td></tr>
          <tr><th>จำนวนผู้อยู่อาศัย</th><td>${hh.residents} คน</td></tr>
          <tr><th>ภูมิภาค</th><td>${hh.region}</td></tr>
          <tr><th>จำนวนอุปกรณ์ที่บันทึก</th><td>${state.appliances.length} รายการ</td></tr>
          <tr><th>สถานะข้อมูล</th><td><span class="badge badge-sample">${hh.is_sample ? 'Sample (CSV)' : 'Actual'}</span></td></tr>
        </tbody>
      </table>
    `;

    // Overview Chart
    destroyChart('overview');
    const ctx = document.getElementById('overviewChart').getContext('2d');
    const avg = a.energy.avgKwhMonth;
    const max = a.energy.maxKwhMonth;
    const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.'];
    const estSeries = [avg * 0.92, avg * 0.96, avg * 1.05, max, avg * 1.08, avg];
    state.charts.overview = new Chart(ctx, {
      type: 'line',
      data: {
        labels: months,
        datasets: [
          {
            label: 'การใช้ไฟประมาณการ (kWh)',
            data: estSeries.map(v => Number(v.toFixed(1))),
            borderColor: '#14532d',
            backgroundColor: 'rgba(20, 83, 45, 0.08)',
            fill: true,
            tension: 0.35
          },
          {
            label: 'ค่าเฉลี่ย/เดือน (kWh)',
            data: months.map(() => Number(avg.toFixed(1))),
            borderColor: '#2563eb',
            borderDash: [5, 5],
            fill: false,
            pointRadius: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom' } }
      }
    });
  }

  function renderAnalytics() {
    // Appliance Chart
    destroyChart('appliance');
    const topApps = state.appliances.slice(0, 7);
    const ctx = document.getElementById('applianceChart').getContext('2d');
    state.charts.appliance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: topApps.length ? topApps.map(x => x.appliance_th) : ['ไม่มีข้อมูลรายละเอียด'],
        datasets: [{
          label: 'kWh/เดือน (ประมาณการ)',
          data: topApps.length ? topApps.map(x => Number(x.kwh_per_month_est || 0)) : [0],
          backgroundColor: '#16a34a',
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } }
      }
    });

    // Energy Logs Table
    const logsBox = document.getElementById('energy-logs-table');
    if (!state.logs.length) {
      logsBox.innerHTML = '<div class="empty-state">ยังไม่มีบันทึกข้อมูลจริง — กรอกฟอร์มด้านบนเพื่อบันทึกลง Supabase</div>';
    } else {
      logsBox.innerHTML = `
        <table>
          <thead><tr><th>วันที่</th><th>ช่วง</th><th>kWh</th><th>ค่าไฟ (฿)</th><th>CO₂ (kg)</th><th>แหล่งข้อมูล</th></tr></thead>
          <tbody>
            ${state.logs.map(l => `
              <tr>
                <td>${l.period_date}</td>
                <td>${l.period_type}</td>
                <td>${fmt(l.kwh_used, 1)}</td>
                <td>${fmt(l.cost_baht, 0)}</td>
                <td>${fmt(l.co2_kg_calc, 1)}</td>
                <td><span class="badge ${l.data_source === 'actual' ? 'badge-actual' : 'badge-sample'}">${l.data_source}</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }

    // Appliances Table
    const appBox = document.getElementById('appliances-table');
    if (!state.appliances.length) {
      appBox.innerHTML = '<div class="empty-state">อาคารนี้ใช้ค่าสรุปเฉลี่ยรายเดือน (ดูรายละเอียดอุปกรณ์ครบชุดได้ที่ H001–H005)</div>';
    } else {
      appBox.innerHTML = `
        <table>
          <thead><tr><th>อุปกรณ์</th><th>รุ่น/สเปก</th><th>kWh/เดือน</th><th>เบอร์ 5</th><th>ประหยัดได้ (฿/ปี)</th></tr></thead>
          <tbody>
            ${state.appliances.map(x => `
              <tr>
                <td><strong>${x.appliance_th}</strong></td>
                <td>${x.option || '-'}</td>
                <td>${fmt(x.kwh_per_month_est, 1)}</td>
                <td>${x.has_label5 === true ? '<span class="badge badge-actual">✓ เบอร์ 5</span>' : x.has_label5 === false ? '<span class="badge badge-high">ไม่ใช่</span>' : '-'}</td>
                <td>${x.baht_per_year_saving ? `~${fmt(x.baht_per_year_saving, 0)}` : '-'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    }
  }

  function renderCarbon() {
    const c = state.analysis?.carbon;
    if (!c) return;

    destroyChart('carbon');
    const ctx = document.getElementById('carbonChart').getContext('2d');
    state.charts.carbon = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['ฐานปัจจุบัน (Baseline)', 'หลังปรับปรุงตามแผน (Est.)'],
        datasets: [{
          label: 'kgCO2eq/ปี',
          data: [Number(c.yearlyCo2Kg.toFixed(1)), Number(c.afterCo2Kg.toFixed(1))],
          backgroundColor: ['#b91c1c', '#16a34a'],
          borderRadius: 8,
          barThickness: 56
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } }
      }
    });

    const goalBox = document.getElementById('carbon-goal-display');
    const latest = state.goals[0];
    if (!latest) {
      goalBox.innerHTML = '<div class="empty-state">ยังไม่ได้ตั้งเป้าหมายลดคาร์บอน</div>';
    } else {
      const targetKg = Number(latest.baseline_co2_kg_year) * (1 - Number(latest.target_reduction_pct) / 100);
      const pct = c.yearlyCo2Kg > 0 ? Math.min(100, Math.round((c.potentialSavingCo2Kg / (c.yearlyCo2Kg * (latest.target_reduction_pct / 100))) * 100)) : 0;
      goalBox.innerHTML = `
        <div class="info-banner" style="margin-bottom:0; display:block;">
          <div><strong>เป้าหมายปี ${latest.target_year}:</strong> ลดลง <strong>${latest.target_reduction_pct}%</strong> (เหลือ ${fmt(targetKg, 1)} kgCO2eq/ปี)</div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          <div style="font-size:12px;">ศักยภาพการลดตามแผนปัจจุบัน: <strong>${pct}%</strong> ของเป้าหมาย (Estimated)</div>
        </div>
      `;
    }
  }

  function renderRecommendations() {
    const a = state.analysis;
    if (!a) return;

    document.getElementById('agent-cards').innerHTML = a.agents.map(ag => `
      <div class="agent-box">
        <h4>🤖 ${ag.agent}</h4>
        <p>${ag.summary}</p>
      </div>
    `).join('');

    const listBox = document.getElementById('action-plans-list');
    if (!state.plans.length) {
      listBox.innerHTML = '<div class="empty-state">กดปุ่ม <strong>"เรียก AI วิเคราะห์และสร้างแผน"</strong> ด้านบน เพื่อให้ Multi-Agent สร้างแผนปฏิบัติการและบันทึกลง Supabase</div>';
    } else {
      listBox.innerHTML = state.plans.map(p => `
        <div class="plan-item ${p.status === 'approved' || p.status === 'completed' ? 'approved' : ''}">
          <div style="flex:1; min-width:240px;">
            <div class="plan-meta">
              <span class="badge badge-${p.priority}">${p.priority.toUpperCase()}</span>
              <span class="badge badge-sample">${p.agent_name}</span>
              <span class="badge ${p.status === 'approved' ? 'badge-actual' : p.status === 'completed' ? 'badge-actual' : 'badge-medium'}">${p.status}</span>
            </div>
            <div class="plan-title">${p.title}</div>
            <div class="plan-reason">${p.reason}</div>
            <div class="plan-stats">
              <span>⚡ ~${fmt(p.est_kwh_saving_year, 1)} kWh/ปี</span>
              <span>💰 ~${fmt(p.est_baht_saving_year, 0)} บาท/ปี</span>
              <span>🌿 ~${fmt(p.est_co2_saving_year, 1)} kgCO2eq/ปี</span>
            </div>
          </div>
          <div style="display:flex; gap:8px; align-items:center;">
            ${p.status === 'proposed' ? `<button class="btn btn-primary btn-sm" onclick="window.clickcamp.updatePlanStatus('${p.id}', 'approved')">✓ อนุมัติแผน</button>` : ''}
            ${p.status === 'approved' ? `<button class="btn btn-outline btn-sm" onclick="window.clickcamp.updatePlanStatus('${p.id}', 'completed')">★ ดำเนินการแล้ว</button>` : ''}
          </div>
        </div>
      `).join('');
    }
  }

  function renderSolar() {
    const area = document.getElementById('solar-area').value;
    const kwh = document.getElementById('solar-kwh').value;
    const region = document.getElementById('solar-region').value;
    const s = window.ClickCampAgents.greenEnergyAgent(area, kwh, region);

    document.getElementById('sol-kw').textContent = fmt(s.usableKw, 1);
    document.getElementById('sol-cost').textContent = fmt(s.estCostThb, 0);
    document.getElementById('sol-save').textContent = fmt(s.estYearlySavingThb, 0);
    document.getElementById('sol-payback').textContent = `คืนทุนประมาณ: ${fmt(s.paybackYears, 1)} ปี`;
    document.getElementById('sol-co2').textContent = fmt(s.estYearlyCo2Kg, 0);
  }

  function renderReports() {
    const approved = state.plans.filter(p => p.status === 'approved' || p.status === 'completed');
    const sumKwh = approved.reduce((s, p) => s + Number(p.est_kwh_saving_year || 0), 0);
    const sumBaht = approved.reduce((s, p) => s + Number(p.est_baht_saving_year || 0), 0);
    const sumCo2 = approved.reduce((s, p) => s + Number(p.est_co2_saving_year || 0), 0);

    document.getElementById('reports-summary').innerHTML = `
      <div class="grid-3">
        <div class="kpi-card">
          <div class="kpi-label">แผนที่อนุมัติแล้ว</div>
          <div class="kpi-value">${approved.length}<span class="kpi-unit">แผน</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">ประหยัดไฟสะสม (Est.)</div>
          <div class="kpi-value" style="color:var(--primary);">${fmt(sumKwh, 0)}<span class="kpi-unit">kWh/ปี</span></div>
          <div class="kpi-sub">~${fmt(sumBaht, 0)} บาท/ปี</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">ลด CO₂ สะสม (Est.)</div>
          <div class="kpi-value" style="color:var(--accent);">${fmt(sumCo2, 1)}<span class="kpi-unit">kg/ปี</span></div>
        </div>
      </div>
    `;
  }

  function renderFactorsTable() {
    const box = document.getElementById('factors-table');
    if (!state.factors.length) return;
    box.innerHTML = `
      <table>
        <thead><tr><th>ประเภท</th><th>รายการ</th><th>ตัวเลือก</th><th>Factor</th><th>หน่วย</th></tr></thead>
        <tbody>
          ${state.factors.slice(0, 15).map(f => `
            <tr>
              <td>${f.type}</td>
              <td>${f.item_th}</td>
              <td>${f.option || '-'}</td>
              <td><strong>${f.factor_value}</strong></td>
              <td>${f.factor_unit || '-'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }

  async function handleAddEnergyLog(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    const kwh = Number(fd.get('kwh_used'));
    const payload = {
      household_id: state.selectedId,
      period_type: fd.get('period_type'),
      period_date: fd.get('period_date'),
      kwh_used: kwh,
      cost_baht: Number(fd.get('cost_baht')),
      data_source: fd.get('data_source'),
      co2_kg_calc: Number((kwh * cfg.EMISSION_FACTOR_KWH).toFixed(2))
    };

    const { error } = await supabase.from('energy_logs').insert(payload);
    if (error) return toast('บันทึกไม่สำเร็จ: ' + error.message);
    toast('✓ บันทึกข้อมูลการใช้ไฟลง Supabase เรียบร้อย');
    e.target.reset();
    e.target.querySelector('input[name="period_date"]').valueAsDate = new Date();
    await loadHouseholdData();
  }

  async function handleAddCarbonGoal(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      household_id: state.selectedId,
      target_reduction_pct: Number(fd.get('target_reduction_pct')),
      target_year: Number(fd.get('target_year')),
      baseline_co2_kg_year: Number((state.analysis?.carbon?.yearlyCo2Kg || 0).toFixed(2))
    };

    const { error } = await supabase.from('carbon_goals').insert(payload);
    if (error) return toast('บันทึกเป้าหมายไม่สำเร็จ: ' + error.message);
    toast('🎯 บันทึกเป้าหมายลดคาร์บอนเรียบร้อย');
    await loadHouseholdData();
  }

  async function handleRunAgents() {
    if (!state.analysis) return;
    const plans = state.analysis.optimization.plans.map(p => ({
      ...p,
      household_id: state.selectedId
    }));
    if (!plans.length) {
      return toast('ไม่พบรายการประหยัดไฟเพิ่มเติมสำหรับอาคารนี้');
    }
    const { error } = await supabase.from('ai_action_plans').insert(plans);
    if (error) return toast('เกิดข้อผิดพลาด: ' + error.message);
    toast(`🤖 สร้างแผนปฏิบัติการ ${plans.length} ข้อเรียบร้อย (รอการอนุมัติ)`);
    await loadHouseholdData();
  }

  async function updatePlanStatus(id, status) {
    const { error } = await supabase.from('ai_action_plans').update({ status }).eq('id', id);
    if (error) return toast('อัปเดตสถานะไม่สำเร็จ: ' + error.message);
    toast(status === 'approved' ? '✓ อนุมัติแผนเรียบร้อย' : '★ บันทึกว่าดำเนินการแล้ว');
    await loadHouseholdData();
  }

  window.clickcamp = { navigate, updatePlanStatus };
  document.addEventListener('DOMContentLoaded', init);
})();
