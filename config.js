// CLICKCAMP Configuration & Constants
// Connected to Supabase project: clickcamp (ap-southeast-1)
window.CLICKCAMP_CONFIG = {
  SUPABASE_URL: 'https://fwkguwmxrcdrrscpdxzt.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ3a2d1d214cmNkcnJzY3BkeHp0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc2NjE4NjUsImV4cCI6MjExMzIzNzg2NX0.lnyqhFLY-HMJy5vCrCOM0bXcPjGMvXbFaMty9EiWGvg',
  // Default factors from idea3-carbon-footprint.csv (GLS Thailand)
  EMISSION_FACTOR_KWH: 0.475, // kgCO2eq/kWh
  ELECTRICITY_PRICE_THB: 5.0, // บาท/kWh
  SOLAR_SUN_HOURS: 4.5,       // ชม./วัน (ค่าเฉลี่ยประเทศไทย)
  SOLAR_SQM_PER_KW: 6.5,      // ตร.ม. ต่อ 1 kWp
  SOLAR_COST_PER_KW: 35000    // บาท/kWp (ประมาณการติดตั้งทั่วไป)
};
