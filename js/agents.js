// CLICKCAMP Multi-Agent Architecture (6 Coordinated Agents)
// Note: All savings and reductions are clearly labeled as ESTIMATES based on CSV factors.

window.ClickCampAgents = (function () {
  const cfg = () => window.CLICKCAMP_CONFIG;

  // 1. Energy Analyst Agent
  function energyAnalystAgent(household, appliances, logs) {
    const actualLogs = (logs || []).filter(l => l.data_source === 'actual');
    const avgKwhMonth = actualLogs.length > 0
      ? actualLogs.reduce((s, l) => s + Number(l.kwh_used), 0) / actualLogs.length
      : Number(household.kwh_month_avg || 0);
    const maxKwhMonth = Number(household.kwh_month_max || avgKwhMonth * 1.25);
    const peakRatio = avgKwhMonth > 0 ? maxKwhMonth / avgKwhMonth : 1;

    const sorted = [...(appliances || [])].sort(
      (a, b) => Number(b.kwh_per_month_est || 0) - Number(a.kwh_per_month_est || 0)
    );
    const topAppliance = sorted[0] || null;

    return {
      agent: 'Energy Analyst Agent',
      summary: `ใช้ไฟเฉลี่ย ${avgKwhMonth.toFixed(1)} kWh/เดือน (สูงสุด ${maxKwhMonth.toFixed(1)} kWh/เดือน)`,
      avgKwhMonth,
      maxKwhMonth,
      estMonthlyCost: avgKwhMonth * cfg().ELECTRICITY_PRICE_THB,
      estYearlyKwh: avgKwhMonth * 12,
      peakRatio,
      topAppliance,
      dataSource: actualLogs.length > 0 ? 'actual' : 'estimated'
    };
  }

  // 2. Waste Detection Agent
  function wasteDetectionAgent(appliances, energyResult) {
    const findings = [];
    for (const app of appliances || []) {
      const kwhSave = Number(app.kwh_per_year_saving || 0);
      const age = Number(app.age_years || 0);
      const note = app.note || '';

      if (kwhSave > 0) {
        findings.push({
          type: 'upgrade_label5',
          appliance: app.appliance_th,
          option: app.option,
          alternative: app.label5_alternative,
          severity: kwhSave >= 800 ? 'high' : kwhSave >= 200 ? 'medium' : 'low',
          reason: note || `อุปกรณ์ไม่มีฉลากเบอร์ 5/ประสิทธิภาพต่ำ มีโอกาสลดการใช้ไฟได้ประมาณ ${kwhSave.toFixed(0)} kWh/ปี`,
          est_kwh_saving_year: kwhSave,
          est_baht_saving_year: Number(app.baht_per_year_saving || kwhSave * cfg().ELECTRICITY_PRICE_THB),
          est_co2_saving_year: Number(app.co2_kg_per_year_saving || kwhSave * cfg().EMISSION_FACTOR_KWH)
        });
      } else if (age >= 10) {
        findings.push({
          type: 'old_equipment',
          appliance: app.appliance_th,
          option: app.option,
          severity: 'medium',
          reason: `อายุการใช้งานประมาณ ${age} ปี แนะนำให้ตรวจสอบและบำรุงรักษา`,
          est_kwh_saving_year: 0,
          est_baht_saving_year: 0,
          est_co2_saving_year: 0
        });
      } else if (note.includes('24 ชม.') || note.includes('ทั้งวัน')) {
        findings.push({
          type: 'always_on',
          appliance: app.appliance_th,
          option: app.option,
          severity: 'low',
          reason: `พบพฤติกรรมเปิดใช้งานต่อเนื่อง (${note}) ควรตั้งเวลาปิดเมื่อไม่ใช้งาน`,
          est_kwh_saving_year: Number(app.kwh_per_year_now || 0) * 0.15,
          est_baht_saving_year: Number(app.kwh_per_year_now || 0) * 0.15 * cfg().ELECTRICITY_PRICE_THB,
          est_co2_saving_year: Number(app.kwh_per_year_now || 0) * 0.15 * cfg().EMISSION_FACTOR_KWH
        });
      }
    }

    if (energyResult.peakRatio > 1.35) {
      findings.push({
        type: 'peak_spike',
        appliance: 'ภาพรวมการใช้ไฟ',
        severity: 'high',
        reason: `ค่าใช้ไฟสูงสุดสูงกว่าค่าเฉลี่ย ${(energyResult.peakRatio * 100 - 100).toFixed(0)}% บ่งชี้โหลดพีคหรือความร้อนสะสม`,
        est_kwh_saving_year: energyResult.estYearlyKwh * 0.08,
        est_baht_saving_year: energyResult.estYearlyKwh * 0.08 * cfg().ELECTRICITY_PRICE_THB,
        est_co2_saving_year: energyResult.estYearlyKwh * 0.08 * cfg().EMISSION_FACTOR_KWH
      });
    }

    return {
      agent: 'Waste Detection Agent',
      summary: `พบจุดที่อาจสูญเสียพลังงาน ${findings.length} รายการ`,
      findings
    };
  }

  // 3. Carbon Agent
  function carbonAgent(energyResult, wasteResult) {
    const ef = cfg().EMISSION_FACTOR_KWH;
    const yearlyCo2Kg = energyResult.estYearlyKwh * ef;
    const potentialSavingCo2Kg = wasteResult.findings.reduce(
      (s, f) => s + Number(f.est_co2_saving_year || 0), 0
    );

    return {
      agent: 'Carbon Agent',
      summary: `ปล่อย CO₂ ประมาณ ${yearlyCo2Kg.toFixed(1)} kgCO2eq/ปี (Factor: ${ef} kgCO2eq/kWh)`,
      emissionFactor: ef,
      yearlyCo2Kg,
      monthlyCo2Kg: yearlyCo2Kg / 12,
      potentialSavingCo2Kg,
      afterCo2Kg: Math.max(0, yearlyCo2Kg - potentialSavingCo2Kg)
    };
  }

  // 4. Optimization Agent
  function optimizationAgent(wasteResult) {
    const plans = wasteResult.findings
      .filter(f => f.est_kwh_saving_year > 0)
      .sort((a, b) => b.est_baht_saving_year - a.est_baht_saving_year)
      .slice(0, 6)
      .map(f => ({
        agent_name: f.type === 'peak_spike' ? 'Energy Analyst Agent' : 'Optimization Agent',
        title: f.alternative
          ? `เปลี่ยน${f.appliance} เป็น ${f.alternative}`
          : f.type === 'always_on'
          ? `ปรับพฤติกรรมใช้งาน${f.appliance}`
          : `ลดโหลดพีค${f.appliance}`,
        reason: f.reason,
        priority: f.severity,
        est_kwh_saving_year: Number(f.est_kwh_saving_year.toFixed(1)),
        est_baht_saving_year: Number(f.est_baht_saving_year.toFixed(0)),
        est_co2_saving_year: Number(f.est_co2_saving_year.toFixed(1)),
        status: 'proposed'
      }));

    return {
      agent: 'Optimization Agent',
      summary: `จัดลำดับแผนปฏิบัติการ ${plans.length} ข้อ (รอผู้ใช้อนุมัติก่อนดำเนินการจริง)`,
      plans
    };
  }

  // 5. Green Energy Agent (Solar Rooftop Evaluation)
  function greenEnergyAgent(roofAreaSqm, monthlyKwh, region) {
    const area = Math.max(0, Number(roofAreaSqm || 0));
    const maxKwByRoof = area / cfg().SOLAR_SQM_PER_KW;
    const regionSunMap = {
      'ภาคอีสาน': 4.8,
      'ภาคเหนือ': 4.6,
      'ภาคกลาง': 4.5,
      'กรุงเทพฯ': 4.4,
      'ปริมณฑล': 4.4,
      'ภาคตะวันออก': 4.5,
      'ภาคใต้': 4.2
    };
    const sunHours = regionSunMap[region] || cfg().SOLAR_SUN_HOURS;
    const recommendedKw = Math.min(maxKwByRoof, Math.max(1.5, (Number(monthlyKwh || 0) / 30) / sunHours));
    const usableKw = Math.floor(recommendedKw * 2) / 2;
    const estMonthlyGenKwh = usableKw * sunHours * 30 * 0.8; // 80% performance ratio
    const estYearlyGenKwh = estMonthlyGenKwh * 12;
    const estCostThb = usableKw * cfg().SOLAR_COST_PER_KW;
    const estYearlySavingThb = estYearlyGenKwh * cfg().ELECTRICITY_PRICE_THB;
    const paybackYears = estYearlySavingThb > 0 ? estCostThb / estYearlySavingThb : 0;
    const estYearlyCo2Kg = estYearlyGenKwh * cfg().EMISSION_FACTOR_KWH;

    return {
      agent: 'Green Energy Agent',
      summary: usableKw >= 1.5
        ? `แนะนำติดตั้ง Solar Rooftop ขนาดประมาณ ${usableKw.toFixed(1)} kWp (คืนทุน ~${paybackYears.toFixed(1)} ปี)`
        : 'พื้นที่หลังคายังไม่เพียงพอสำหรับโซลาร์เซลล์ขนาดมาตรฐาน แนะนำลดการใช้ไฟก่อน',
      region: region || 'ค่าเฉลี่ยประเทศไทย',
      sunHours,
      usableKw,
      estMonthlyGenKwh,
      estYearlyGenKwh,
      estCostThb,
      estYearlySavingThb,
      paybackYears,
      estYearlyCo2Kg
    };
  }

  // 6. Orchestrator Agent
  function runOrchestrator(household, appliances, logs) {
    const energy = energyAnalystAgent(household, appliances, logs);
    const waste = wasteDetectionAgent(appliances, energy);
    const carbon = carbonAgent(energy, waste);
    const optimization = optimizationAgent(waste);
    const roofArea = Number(household.roof_area_sqm || (household.home_type === 'บ้านเดี่ยว' ? 40 : household.home_type === 'ร้านค้าห้องแถว' ? 35 : household.home_type === 'ทาวน์เฮาส์' ? 25 : 10));
    const solar = greenEnergyAgent(roofArea, energy.avgKwhMonth, household.region);

    return {
      timestamp: new Date().toISOString(),
      agents: [energy, waste, carbon, optimization, solar],
      energy,
      waste,
      carbon,
      optimization,
      solar
    };
  }

  return {
    energyAnalystAgent,
    wasteDetectionAgent,
    carbonAgent,
    optimizationAgent,
    greenEnergyAgent,
    runOrchestrator
  };
})();
