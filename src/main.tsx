import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { createDemoApi } from './data/demo';
import { createSupabaseApi } from './data/supabase';
import '@fontsource-variable/noto-sans-tc';
import '@fontsource-variable/nunito';
import '@fontsource/huninn/400.css';
import './styles.css';

function browserStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

const api = SUPABASE_URL && SUPABASE_KEY
  ? createSupabaseApi(SUPABASE_URL, SUPABASE_KEY)
  : createDemoApi(browserStorage());

createRoot(document.getElementById('root')!).render(<StrictMode><App api={api} /></StrictMode>);
