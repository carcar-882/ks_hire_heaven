import { createClient } from '@supabase/supabase-js';

const env = (typeof import.meta !== 'undefined' && import.meta.env)
  ? import.meta.env
  : (typeof process !== 'undefined' && process.env) ? process.env : {};

const supabaseUrl = (env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (env.VITE_SUPABASE_ANON_KEY || '').trim();

export const hasCustomSupabase = () => {
  return Boolean(supabaseUrl && supabaseAnonKey);
};

export const supabase = hasCustomSupabase()
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;
