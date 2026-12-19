-- CLICKCAMP v2 Schema: Supabase Auth + Private Household Data + RLS
-- Run this SQL once in Supabase Dashboard -> SQL Editor

-- 1. User Profiles (linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  full_name text,
  created_at timestamptz DEFAULT now()
);

-- 2. User Household Assessments (private per user)
CREATE TABLE IF NOT EXISTS public.user_households (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  home_type text NOT NULL,
  residents integer NOT NULL DEFAULT 1,
  region text NOT NULL,
  weekdays_per_week numeric NOT NULL DEFAULT 5,
  holidays_per_week numeric NOT NULL DEFAULT 2,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- 3. Selected Appliances per Assessment (from carbon_factors reference data)
CREATE TABLE IF NOT EXISTS public.user_appliances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id uuid NOT NULL REFERENCES public.user_households(id) ON DELETE CASCADE,
  appliance_th text NOT NULL,
  option text,
  quantity integer NOT NULL DEFAULT 1,
  watt_each numeric NOT NULL,
  weekday_hours numeric NOT NULL DEFAULT 0,
  holiday_hours numeric NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

-- 4. Assessment Results (calculated deterministically)
CREATE TABLE IF NOT EXISTS public.assessment_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  household_id uuid NOT NULL REFERENCES public.user_households(id) ON DELETE CASCADE,
  monthly_kwh numeric NOT NULL,
  yearly_kwh numeric NOT NULL,
  monthly_cost_thb numeric NOT NULL,
  monthly_co2_kg numeric NOT NULL,
  yearly_co2_kg numeric NOT NULL,
  weekday_monthly_kwh numeric NOT NULL,
  holiday_monthly_kwh numeric NOT NULL,
  status_level text NOT NULL CHECK (status_level IN ('GOOD', 'MODERATE', 'HIGH')),
  ref_avg_kwh numeric,
  emission_factor numeric NOT NULL DEFAULT 0.475,
  price_per_kwh numeric NOT NULL DEFAULT 5.0,
  created_at timestamptz DEFAULT now()
);

-- Enable Row Level Security (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_households ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_appliances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_results ENABLE ROW LEVEL SECURITY;

-- Policies: users can only access their own data
CREATE POLICY "profiles_own" ON public.profiles
  FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE POLICY "user_households_own" ON public.user_households
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "user_appliances_own" ON public.user_appliances
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "assessment_results_own" ON public.assessment_results
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_user_households_user ON public.user_households(user_id);
CREATE INDEX IF NOT EXISTS idx_user_appliances_hh ON public.user_appliances(household_id);
CREATE INDEX IF NOT EXISTS idx_assessment_results_hh ON public.assessment_results(household_id);

-- Reference tables (carbon_factors & households from CSV) remain read-only public
-- Already created in initial migration.
