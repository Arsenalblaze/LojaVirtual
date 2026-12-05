require("dotenv").config();

const { createClient } = require("@supabase/supabase-js");

const required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ADMIN_EMAIL", "ADMIN_PASSWORD", "ADMIN_NAME"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Define no .env: ${missing.join(", ")}`);
  process.exit(1);
}

async function main() {
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  const email = process.env.ADMIN_EMAIL.toLowerCase();
  const created = await supabase.auth.admin.createUser({
    email,
    password: process.env.ADMIN_PASSWORD,
    email_confirm: true,
    user_metadata: { name: process.env.ADMIN_NAME }
  });
  if (created.error) throw created.error;
  const profile = await supabase.from("profiles").update({
    name: process.env.ADMIN_NAME,
    email,
    role: "super_admin"
  }).eq("id", created.data.user.id);
  if (profile.error) throw profile.error;
  console.log(`Super administrador criado: ${email}`);
}

main().catch((error) => {
  console.error("Não foi possível criar o administrador:", error.message);
  process.exitCode = 1;
});
