// CLICKCAMP Deterministic Energy & Carbon Calculation Engine
// Uses ONLY verified formulas and reference factors from Supabase CSV datasets.
window.ClickCampCalc = (function () {
  const WEEKS_PER_YEAR = 52;
  const MONTHS_PER_YEAR = 12;

  function buildTimeOptions() {
    const opts = [{ value: 0, label: 'ไม่ได้ใช้งาน (0 ชม.)' }, { value: 0.25, label: 'น้อยกว่า 30 นาที (~15 นาที)' }, { value: 0.5, label: '30 นาที (0.5 ชม.)' }];
    for (let h = 1; h <= 24; h += 0.5) {
      if (h === 24.5) break;
      const label = Number.isInteger(h) ? `${h} ชั่วโมง` : `${Math.floor(h)} ชม. 30 นาที`;
      opts.push({ value: h, label });
    }
    return opts;
  }

  function calculateHousehold(household, appliances, emissionFactor, pricePerKwh, refHouseholds) {
    const ef = Number(emissionFactor || 0.475);
    const price = Number(pricePerKwh || 5.0);
    const wdPerWeek = Number(household.weekdays_per_week || 5);
    const hdPerWeek = Number(household.holidays_per_week || 2);

    const wdDaysYear = wdPerWeek * WEEKS_PER_YEAR;
    const hdDaysYear = hdPerWeek * WEEKS_PER_YEAR;

    let weekdayYearlyKwh = 0;
    let holidayYearlyKwh = 0;

    const breakdown = appliances.map(a => {
      const watt = Number(a.watt_each || 0);
      const qty = Math.max(1, Number(a.quantity || 1));
      const wdHrs = Math.max(0, Number(a.weekday_hours || 0));
      const hdHrs = Math.max(0, Number(a.holiday_hours || 0));

      // Deterministic formula: kWh = (Watt * Usage Hours * Quantity) / 1000
      const wdDayKwh = (watt * wdHrs * qty) / 1000;
      const hdDayKwh = (watt * hdHrs * qty) / 1000;

      const wdYr = wdDayKwh * wdDaysYear;
      const hdYr = hdDayKwh * hdDaysYear;
      const yrKwh = wdYr + hdYr;
      const moKwh = yrKwh / MONTHS_PER_YEAR;
      const moCost = moKwh * price;
      const moCo2 = moKwh * ef;

      weekdayYearlyKwh += wdYr;
      holidayYearlyKwh += hdYr;

      return {
        ...a,
        wdDayKwh,
        hdDayKwh,
        weekdayMonthlyKwh: wdYr / MONTHS_PER_YEAR,
        holidayMonthlyKwh: hdYr / MONTHS_PER_YEAR,
        monthlyKwh: moKwh,
        yearlyKwh: yrKwh,
        monthlyCostThb: moCost,
        monthlyCo2Kg: moCo2,
        yearlyCo2Kg: yrKwh * ef
      };
    }).sort((a, b) => b.monthlyKwh - a.monthlyKwh);

    const yearlyKwh = weekdayYearlyKwh + holidayYearlyKwh;
    const monthlyKwh = yearlyKwh / MONTHS_PER_YEAR;
    const weekdayMonthlyKwh = weekdayYearlyKwh / MONTHS_PER_YEAR;
    const holidayMonthlyKwh = holidayYearlyKwh / MONTHS_PER_YEAR;
    const monthlyCostThb = monthlyKwh * price;
    const yearlyCostThb = yearlyKwh * price;
    const monthlyCo2Kg = monthlyKwh * ef;
    const yearlyCo2Kg = yearlyKwh * ef;

    const status = evaluateStatus(monthlyKwh, household, refHouseholds);

    return {
      breakdown,
      monthlyKwh,
      yearlyKwh,
      weekdayMonthlyKwh,
      holidayMonthlyKwh,
      monthlyCostThb,
      yearlyCostThb,
      monthlyCo2Kg,
      yearlyCo2Kg,
      emissionFactor: ef,
      pricePerKwh: price,
      refAvgKwh: status.refAvgKwh,
      refCount: status.refCount,
      statusLevel: status.statusLevel,
      statusTitle: status.statusTitle,
      statusEmoji: status.statusEmoji,
      statusMessage: status.statusMessage
    };
  }

  function evaluateStatus(monthlyKwh, household, refHouseholds) {
    const sameTypeRefs = (refHouseholds || []).filter(h => h.home_type === household.home_type && Number(h.kwh_month_avg) > 0);
    let refAvgKwh = null;
    let statusLevel = 'MODERATE';
    let statusTitle = 'ปานกลาง (ควรปรับปรุงบางจุด)';
    let statusEmoji = '😐';
    let statusMessage = 'ข้อมูลอ้างอิงประเภทบ้านนี้ยังมีจำนวนจำกัด กรุณาดูรายละเอียดอุปกรณ์ที่ใช้ไฟสูงสุดด้านล่าง';

    if (sameTypeRefs.length >= 2) {
      refAvgKwh = sameTypeRefs.reduce((s, r) => s + Number(r.kwh_month_avg), 0) / sameTypeRefs.length;
      const ratio = monthlyKwh / refAvgKwh;

      if (ratio <= 0.9) {
        statusLevel = 'GOOD';
        statusTitle = 'ดีมาก (ใช้พลังงานได้อย่างมีประสิทธิภาพ)';
        statusEmoji = '😊';
        statusMessage = `การใช้ไฟของคุณ (~${monthlyKwh.toFixed(1)} kWh/เดือน) ต่ำกว่าค่าเฉลี่ย${household.home_type}ในฐานข้อมูล (${refAvgKwh.toFixed(1)} kWh/เดือน)`;
      } else if (ratio <= 1.2) {
        statusLevel = 'MODERATE';
        statusTitle = 'ปานกลาง (มีโอกาสลดค่าไฟเพิ่มได้)';
        statusEmoji = '😐';
        statusMessage = `การใช้ไฟของคุณ (~${monthlyKwh.toFixed(1)} kWh/เดือน) ใกล้เคียงค่าเฉลี่ย${household.home_type}ในฐานข้อมูล (${refAvgKwh.toFixed(1)} kWh/เดือน)`;
      } else {
        statusLevel = 'HIGH';
        statusTitle = 'ใช้ไฟสูง (ควรเร่งปรับปรุงเพื่อลดค่าไฟและ CO₂)';
        statusEmoji = '😟';
        statusMessage = `การใช้ไฟของคุณ (~${monthlyKwh.toFixed(1)} kWh/เดือน) สูงกว่าค่าเฉลี่ย${household.home_type}ในฐานข้อมูล (${refAvgKwh.toFixed(1)} kWh/เดือน) แนะนำเริ่มลดที่อุปกรณ์อันดับต้นๆ`;
      }
    }

    return {
      refAvgKwh,
      refCount: sameTypeRefs.length,
      statusLevel,
      statusTitle,
      statusEmoji,
      statusMessage
    };
  }

  function findBestAlternative(item, carbonFactors) {
    const sameCategory = (carbonFactors || []).filter(cf =>
      cf.type === 'electricity' && cf.item_th === item.appliance_th && Number(cf.watt) > 0
    );
    return sameCategory
      .filter(cf => Number(cf.watt) < Number(item.watt_each) * 0.9)
      .sort((a, b) => Number(a.watt) - Number(b.watt))[0] || null;
  }

  function getCarbonEquivalents(co2KgPerMonth, emissionFactor) {
    const co2Mo = Math.max(0, Number(co2KgPerMonth || 0));
    const co2Yr = co2Mo * MONTHS_PER_YEAR;
    const ef = Number(emissionFactor || 0.475);
    const chargeCo2 = 0.015 * ef; // ~15 Wh per full smartphone charge
    return {
      treesPerYear: co2Yr / 10,        // ~10 kgCO2/ต้น/ปี (ค่าประมาณต้นไม้ในไทย)
      carKmPerMonth: co2Mo / 0.192,    // ~0.192 kgCO2/กม. (รถยนต์นั่งส่วนบุคคลเฉลี่ย)
      phoneChargesPerMonth: chargeCo2 > 0 ? co2Mo / chargeCo2 : 0
    };
  }

  function generateRecommendations(result, carbonFactors) {
    const recs = [];
    const ef = result.emissionFactor;
    const price = result.pricePerKwh;
    const top = result.breakdown.slice(0, 3);

    top.forEach((item, idx) => {
      if (item.monthlyKwh <= 0) return;

      // Check if there is a lower-watt option of the same appliance in carbon_factors
      const betterOpt = findBestAlternative(item, carbonFactors);

      if (betterOpt) {
        const ratio = (Number(item.watt_each) - Number(betterOpt.watt)) / Number(item.watt_each);
        const saveMoKwh = item.monthlyKwh * ratio;
        const saveMoBaht = saveMoKwh * price;
        const saveMoCo2 = saveMoKwh * ef;

        recs.push({
          title: `#${idx + 1} ลดการใช้ไฟจาก ${item.appliance_th} (${item.option || 'รุ่นปัจจุบัน'})`,
          reason: `เป็นอุปกรณ์ที่ใช้ไฟสูงสุดอันดับ ${idx + 1} ของบ้าน (~${item.monthlyKwh.toFixed(1)} kWh/เดือน, ${item.monthlyCo2Kg.toFixed(1)} kgCO₂e/เดือน) จากฐานข้อมูลพบตัวเลือกที่กินไฟน้อยกว่าคือ "${betterOpt.option}" (${Number(betterOpt.watt).toFixed(0)} W เทียบกับ ${Number(item.watt_each).toFixed(0)} W)`,
          action: `พิจารณาเปลี่ยนเป็นรุ่นประสิทธิภาพสูงขึ้น (${betterOpt.option}) หรือบำรุงรักษา/ล้างทำความสะอาดอย่างสม่ำเสมอ`,
          saveMoKwh,
          saveMoBaht,
          saveMoCo2
        });
      } else {
        // Behavioral estimate: reduce usage by 15%
        const saveMoKwh = item.monthlyKwh * 0.15;
        const saveMoBaht = saveMoKwh * price;
        const saveMoCo2 = saveMoKwh * ef;

        recs.push({
          title: `#${idx + 1} บริหารเวลาใช้งาน ${item.appliance_th}`,
          reason: `เป็นอุปกรณ์ที่ใช้ไฟสูงสุดอันดับ ${idx + 1} ของบ้าน (~${item.monthlyKwh.toFixed(1)} kWh/เดือน, ${item.monthlyCo2Kg.toFixed(1)} kgCO₂e/เดือน) เปิดใช้วันธรรมดา ${item.weekday_hours} ชม./วัน และวันหยุด ${item.holiday_hours} ชม./วัน`,
          action: `ทดลองลดเวลาเปิดใช้งานลงประมาณ 15% หรือตั้งเวลาปิดอัตโนมัติเมื่อไม่ใช้งาน`,
          saveMoKwh,
          saveMoBaht,
          saveMoCo2
        });
      }
    });

    if (result.holidayMonthlyKwh > result.weekdayMonthlyKwh * 0.6 && result.holidayMonthlyKwh > 0) {
      recs.push({
        title: 'สังเกตการใช้ไฟช่วงวันหยุดสูงเป็นพิเศษ',
        reason: `สัดส่วนไฟในวันหยุดคิดเป็นประมาณ ${((result.holidayMonthlyKwh / result.monthlyKwh) * 100).toFixed(0)}% ของทั้งเดือน แม้จำนวนวันหยุดจะน้อยกว่าวันธรรมดา`,
        action: 'แนะนำตรวจสอบการเปิดเครื่องปรับอากาศหรือเครื่องใช้ไฟฟ้าพร้อมกันหลายห้องในช่วงวันหยุด และใช้พัดลมช่วยหมุนเวียนอากาศ',
        saveMoKwh: result.holidayMonthlyKwh * 0.1,
        saveMoBaht: result.holidayMonthlyKwh * 0.1 * price,
        saveMoCo2: result.holidayMonthlyKwh * 0.1 * ef
      });
    }

    return recs;
  }

  return {
    buildTimeOptions,
    calculateHousehold,
    evaluateStatus,
    findBestAlternative,
    getCarbonEquivalents,
    generateRecommendations
  };
})();
