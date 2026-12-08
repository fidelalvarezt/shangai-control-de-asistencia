// Crea un unico cliente de Supabase para toda la app.
// window.SUPABASE_URL y window.SUPABASE_ANON_KEY los entrega el servidor
// mediante /config.js (ver server.js). Aqui NO hay ninguna clave escrita.

const supabaseCliente = supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});
