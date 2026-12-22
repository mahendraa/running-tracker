export type Role = 'admin' | 'coach' | 'runner';
export type Dist = 5 | 10;

export type Profile = {
  id: string;
  display_name: string;
  role: Role;
  group_id: string;
  weekly_target_km: number | null;
};

export type RunningGroup = { id: string; name: string; can_manage: boolean };

export type Runner = {
  id: string;
  name: string;
  user_id: string | null;
  group_id: string;
  created_at: string;
};

export type WeekRow = {
  runner_id: string;
  week_start: string; // YYYY-MM-DD, always a Monday
  km: number;
};

export type DayMileage = {
  runner_id: string;
  mileage_date: string; // YYYY-MM-DD
  km: number;
  updated_at?: string;
};

export type Trial = {
  id: string;
  runner_id: string;
  trial_date: string; // YYYY-MM-DD
  distance_km: Dist;
  splits_sec: number[];
  avg_heart_rate: number | null;
  max_heart_rate: number | null;
};

export type TrialX = Trial & { total: number };

export type Sel = { runnerId: string | null; dist: Dist; trialId: string | null };
