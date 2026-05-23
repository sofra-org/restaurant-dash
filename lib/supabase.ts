import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
  ?? 'https://hzrcqglywttmxjqkhzrc.backend.onspace.ai';

const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ?? 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJpYXQiOjE3NzY0ODE3ODgsImV4cCI6MjA5MTg0MTc4OCwiaXNzIjoib25zcGFjZSIsInJlZiI6Imh6cmNxZ2x5d3R0bXhqcWtoenJjIiwicm9sZSI6ImFub24ifQ.hGkfTV4ti-amnnkPPof7g0h96GM2Zfc7nAIIc7X7iRU';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
