import csv
import os

os.makedirs('supabase', exist_ok=True)


def sql_str(v):
    if v is None or str(v).strip() == '':
        return 'NULL'
    return "'" + str(v).replace("'", "''") + "'"


def sql_num(v):
    if v is None or str(v).strip() == '':
        return 'NULL'
    try:
        float(v)
        return str(v).strip()
    except ValueError:
        return 'NULL'


def sql_bool(v):
    if v is None or str(v).strip() == '':
        return 'NULL'
    s = str(v).strip().lower()
    if s in ('true', '1', 'yes'):
        return 'true'
    if s in ('false', '0', 'no'):
        return 'false'
    return 'NULL'


# 1. carbon_factors from idea3-carbon-footprint.csv
cf_rows = []
with open('idea3-carbon-footprint.csv', encoding='utf-8-sig') as f:
    for r in csv.DictReader(f):
        cf_rows.append(
            f"({sql_str(r['type'])}, {sql_str(r['item_th'])}, {sql_str(r['option'])}, "
            f"{sql_num(r['factor_value'])}, {sql_str(r['factor_unit'])}, {sql_num(r['watt'])}, "
            f"{sql_num(r['hours_per_day'])}, {sql_num(r['kwh_per_year'])}, {sql_num(r['co2_kg_per_year'])})"
        )

# 2. households & household_appliances from idea2-electricity-usage-agent.csv
hh_map = {}
app_rows = []
with open('idea2-electricity-usage-agent.csv', encoding='utf-8-sig') as f:
    for r in csv.DictReader(f):
        hid = (r['household_id'] or '').strip()
        if not hid:
            continue
        if hid not in hh_map:
            hh_map[hid] = (
                f"({sql_str(hid)}, {sql_str(r['home_type'])}, {sql_num(r['residents']) or '1'}, "
                f"{sql_str(r['region'])}, {sql_num(r['household_kwh_month_avg'])}, "
                f"{sql_num(r['household_kwh_month_max'])}, true)"
            )
        app_rows.append(
            f"({sql_str(hid)}, {sql_str(r['appliance_th'])}, {sql_str(r['option'])}, "
            f"{sql_num(r['quantity']) or '1'}, {sql_num(r['watt_each'])}, {sql_num(r['hours_per_day'])}, "
            f"{sql_bool(r['has_label5'])}, {sql_num(r['label5_stars'])}, {sql_num(r['age_years'])}, "
            f"{sql_num(r['kwh_per_month_est'])}, {sql_str(r['note'])}, {sql_str(r['label5_alternative'])}, "
            f"{sql_num(r['kwh_per_year_now'])}, {sql_num(r['kwh_per_year_saving'])}, "
            f"{sql_num(r['baht_per_year_saving'])}, {sql_num(r['co2_kg_per_year_saving'])})"
        )

with open('supabase/seed_carbon_factors.sql', 'w', encoding='utf-8') as f:
    f.write(
        'INSERT INTO public.carbon_factors '
        '(type, item_th, option, factor_value, factor_unit, watt, hours_per_day, kwh_per_year, co2_kg_per_year) VALUES\n'
        + ',\n'.join(cf_rows)
        + ';\n'
    )

with open('supabase/seed_households.sql', 'w', encoding='utf-8') as f:
    f.write(
        'INSERT INTO public.households '
        '(household_id, home_type, residents, region, kwh_month_avg, kwh_month_max, is_sample) VALUES\n'
        + ',\n'.join(hh_map.values())
        + '\nON CONFLICT (household_id) DO NOTHING;\n'
    )

with open('supabase/seed_appliances.sql', 'w', encoding='utf-8') as f:
    f.write(
        'INSERT INTO public.household_appliances '
        '(household_id, appliance_th, option, quantity, watt_each, hours_per_day, has_label5, label5_stars, age_years, kwh_per_month_est, note, label5_alternative, kwh_per_year_now, kwh_per_year_saving, baht_per_year_saving, co2_kg_per_year_saving) VALUES\n'
        + ',\n'.join(app_rows)
        + ';\n'
    )

print(f"OK: {len(cf_rows)} carbon_factors, {len(hh_map)} households, {len(app_rows)} appliances")
