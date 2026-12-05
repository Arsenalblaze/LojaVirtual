require("dotenv").config();

const express = require("express");
const { createClient } = require("@supabase/supabase-js");
const path = require("node:path");

const requiredEnv = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
const missingEnv = requiredEnv.filter((key) => !process.env[key]);
if (missingEnv.length) {
  console.error(`Configuração em falta: ${missingEnv.join(", ")}. Copia .env.example para .env e preenche os valores.`);
  process.exit(1);
}

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});
const authClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function result(response) {
  if (response.error) {
    console.error("Supabase:", response.error.message);
    throw new HttpError(500, "Não foi possível concluir a operação. Tenta novamente.");
  }
  return response.data;
}

function requiredText(value, label, max = 500) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new HttpError(400, `${label} é obrigatório e deve ter até ${max} caracteres.`);
  }
  return value.trim();
}

function requiredDate(value, label) {
  const date = requiredText(value, label, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new HttpError(400, `${label} inválida.`);
  const [year, month, day] = match.slice(1).map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw new HttpError(400, `${label} inválida.`);
  }
  return date;
}

function mapProfile(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || "",
    role: row.role,
    createdAt: row.created_at
  };
}

function mapBooking(row, profiles = {}) {
  const profile = profiles[row.user_id];
  return {
    id: row.id,
    userId: row.user_id,
    userName: profile?.name || row.profile?.name || "",
    phone: profile?.phone || row.profile?.phone || "",
    email: profile?.email || row.profile?.email || "",
    number: row.number,
    date: row.date,
    note: row.note,
    items: (row.booking_items || []).map((item) => ({
      id: item.service_id || item.id,
      name: item.name,
      price: Number(item.price)
    })),
    total: Number(row.total),
    status: row.status,
    createdAt: row.created_at
  };
}

function mapMessage(row, profiles = {}) {
  const profile = profiles[row.user_id] || {};
  return {
    id: row.id,
    userId: row.user_id,
    userName: profile.name || "",
    email: profile.email || "",
    phone: profile.phone || "",
    subject: row.subject,
    body: row.body,
    reply: row.reply || "",
    read: row.read,
    createdAt: row.created_at
  };
}

function mapNotification(row) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    body: row.body,
    read: row.read,
    createdAt: row.created_at
  };
}

function mapSettings(row) {
  return {
    name: row.name,
    tagline: row.tagline,
    address: row.address,
    phone: row.phone,
    whatsapp: row.whatsapp,
    email: row.email,
    instagram: row.instagram,
    facebook: row.facebook,
    hours: row.hours,
    announcement: row.announcement
  };
}

async function optionalAuth(req, _res, next) {
  try {
    const header = req.get("authorization") || "";
    if (!header.startsWith("Bearer ")) {
      req.user = null;
      return next();
    }
    const token = header.slice(7);
    const authResult = await supabase.auth.getUser(token);
    if (authResult.error || !authResult.data.user) {
      throw new HttpError(401, "A sessão expirou. Inicia sessão novamente.");
    }
    const profile = result(await supabase.from("profiles").select("*").eq("id", authResult.data.user.id).single());
    req.user = mapProfile(profile);
    next();
  } catch (error) {
    next(error);
  }
}

function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, "Inicia sessão para continuar."));
  next();
}

function requireAdmin(req, _res, next) {
  if (!req.user || !["admin", "super_admin"].includes(req.user.role)) {
    return next(new HttpError(403, "Acesso reservado à administração."));
  }
  next();
}

function requireSuperAdmin(req, _res, next) {
  if (!req.user || req.user.role !== "super_admin") {
    return next(new HttpError(403, "Esta operação requer acesso de super administrador."));
  }
  next();
}

async function createNotification(userId, title, body) {
  return result(await supabase.from("notifications").insert({ user_id: userId, title, body }).select().single());
}

app.post("/api/auth/register", async (req, res) => {
  const name = requiredText(req.body.name, "Nome", 120);
  const email = requiredText(req.body.email, "Email", 254).toLowerCase();
  const password = requiredText(req.body.password, "Palavra-passe", 128);
  const phone = typeof req.body.phone === "string" ? req.body.phone.trim().slice(0, 40) : "";
  if (password.length < 8) throw new HttpError(400, "A palavra-passe deve ter pelo menos 8 caracteres.");
  const response = await authClient.auth.signUp({
    email,
    password,
    options: { data: { name, phone } }
  });
  if (response.error) throw new HttpError(400, response.error.message);
  if (!response.data.session) {
    return res.status(202).json({ message: "Confirma o teu email para concluir o registo." });
  }
  res.status(201).json({ session: response.data.session });
});

app.post("/api/auth/login", async (req, res) => {
  const email = requiredText(req.body.email, "Email", 254).toLowerCase();
  const password = requiredText(req.body.password, "Palavra-passe", 128);
  const response = await authClient.auth.signInWithPassword({ email, password });
  if (response.error || !response.data.session) {
    throw new HttpError(401, "Email ou palavra-passe incorretos.");
  }
  res.json({ session: response.data.session });
});

app.post("/api/auth/refresh", async (req, res) => {
  const refreshToken = requiredText(req.body.refreshToken, "Sessão", 2048);
  const response = await authClient.auth.refreshSession({ refresh_token: refreshToken });
  if (response.error || !response.data.session) {
    throw new HttpError(401, "A sessão expirou. Inicia sessão novamente.");
  }
  res.json({ session: response.data.session });
});

app.get("/api/bootstrap", optionalAuth, async (req, res) => {
  const [
    servicesResponse,
    faqsResponse,
    settingsResponse,
    profilesResponse,
    bookingsResponse,
    messagesResponse,
    notificationsResponse
  ] = await Promise.all([
    supabase.from("services").select("*").order("created_at"),
    supabase.from("faqs").select("*").order("created_at"),
    supabase.from("shop_settings").select("*").eq("id", 1).single(),
    req.user?.role === "admin" || req.user?.role === "super_admin"
      ? supabase.from("profiles").select("*").order("created_at")
      : req.user
        ? supabase.from("profiles").select("*").eq("id", req.user.id)
        : Promise.resolve({ data: [], error: null }),
    req.user
      ? (() => {
          let query = supabase.from("bookings").select("*, booking_items(*)").order("date").order("number");
          if (!["admin", "super_admin"].includes(req.user.role)) query = query.eq("user_id", req.user.id);
          return query;
        })()
      : Promise.resolve({ data: [], error: null }),
    req.user
      ? (() => {
          let query = supabase.from("messages").select("*").order("created_at", { ascending: false });
          if (!["admin", "super_admin"].includes(req.user.role)) query = query.eq("user_id", req.user.id);
          return query;
        })()
      : Promise.resolve({ data: [], error: null }),
    req.user
      ? (() => {
          let query = supabase.from("notifications").select("*").order("created_at", { ascending: false });
          if (!["admin", "super_admin"].includes(req.user.role)) query = query.eq("user_id", req.user.id);
          return query.limit(200);
        })()
      : Promise.resolve({ data: [], error: null })
  ]);
  const services = result(servicesResponse);
  const faqs = result(faqsResponse);
  const settings = result(settingsResponse);
  const profiles = result(profilesResponse).map(mapProfile);
  const profileMap = Object.fromEntries(profiles.map((profile) => [profile.id, profile]));
  const bookings = result(bookingsResponse).map((booking) => mapBooking(booking, profileMap));
  const messages = result(messagesResponse).map((message) => mapMessage(message, profileMap));
  const notifications = result(notificationsResponse).map(mapNotification);
  res.json({
    currentUser: req.user?.id || null,
    users: profiles,
    cuts: services.map((service) => ({
      id: service.id,
      name: service.name,
      description: service.description,
      price: Number(service.price),
      image: service.image,
      featured: service.featured,
      active: service.active
    })),
    bookings,
    messages,
    notifications,
    faqs: faqs.map((faq) => ({ id: faq.id, q: faq.question, a: faq.answer })),
    settings: mapSettings(settings)
  });
});

app.get("/api/queue", async (req, res) => {
  const date = requiredDate(req.query.date, "Data");
  const rows = result(await supabase.from("bookings")
    .select("id,user_id,number,date,status,booking_items(name)")
    .eq("date", date)
    .neq("status", "Cancelada")
    .order("number"));
  const ids = [...new Set(rows.map((row) => row.user_id))];
  const profiles = ids.length
    ? result(await supabase.from("profiles").select("id,name").in("id", ids))
    : [];
  const names = Object.fromEntries(profiles.map((profile) => [profile.id, profile.name]));
  res.json(rows.map((row) => {
    const parts = (names[row.user_id] || "Cliente").trim().split(/\s+/);
    return {
      id: row.id,
      number: row.number,
      status: row.status,
      userName: `${parts[0]} ${parts.length > 1 ? parts[parts.length - 1].charAt(0) : ""}`.trim(),
      items: (row.booking_items || []).map((item) => ({ name: item.name }))
    };
  }));
});

app.patch("/api/profile", optionalAuth, requireAuth, async (req, res) => {
  const name = requiredText(req.body.name, "Nome", 120);
  const phone = typeof req.body.phone === "string" ? req.body.phone.trim().slice(0, 40) : "";
  const row = result(await supabase.from("profiles").update({ name, phone }).eq("id", req.user.id).select().single());
  res.json(mapProfile(row));
});

app.post("/api/bookings", optionalAuth, requireAuth, async (req, res) => {
  const date = requiredDate(req.body.date, "Data");
  const note = typeof req.body.note === "string" ? req.body.note.trim().slice(0, 500) : "";
  const ids = Array.isArray(req.body.serviceIds) ? req.body.serviceIds : [];
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (ids.length === 0 || ids.length > 10 || ids.some((id) => typeof id !== "string" || !uuidPattern.test(id)) ||
      new Set(ids).size !== ids.length) {
    throw new HttpError(400, "A seleção de serviços é inválida.");
  }
  const response = await supabase.rpc("create_booking", {
    p_user_id: req.user.id,
    p_date: date,
    p_note: note,
    p_service_ids: ids
  });
  if (response.error?.code === "P0001") throw new HttpError(400, response.error.message);
  const created = result(response);
  const row = result(await supabase.from("bookings")
    .select("*, booking_items(*)")
    .eq("id", created.id)
    .single());
  res.status(201).json(mapBooking(row, { [req.user.id]: req.user }));
});

app.post("/api/messages", optionalAuth, requireAuth, async (req, res) => {
  const subject = requiredText(req.body.subject, "Assunto", 160);
  const body = requiredText(req.body.body, "Mensagem", 4000);
  const row = result(await supabase.from("messages")
    .insert({ user_id: req.user.id, subject, body })
    .select().single());
  await createNotification(req.user.id, "Mensagem enviada", "A tua mensagem foi enviada à administração.");
  res.status(201).json(mapMessage(row, { [req.user.id]: req.user }));
});

app.patch("/api/bookings/:id/status", optionalAuth, requireAuth, requireAdmin, async (req, res) => {
  const allowed = ["A aguardar", "Confirmada", "Em atendimento", "Concluída", "Cancelada"];
  if (!allowed.includes(req.body.status)) throw new HttpError(400, "Estado de marcação inválido.");
  const row = result(await supabase.from("bookings")
    .update({ status: req.body.status })
    .eq("id", req.params.id)
    .select("*, booking_items(*)").single());
  await createNotification(row.user_id, "Atualização da marcação", `A tua marcação #${row.number} está: ${row.status}.`);
  const profile = result(await supabase.from("profiles").select("*").eq("id", row.user_id).single());
  res.json(mapBooking(row, { [profile.id]: mapProfile(profile) }));
});

app.post("/api/admin/notifications", optionalAuth, requireAuth, requireAdmin, async (req, res) => {
  const title = requiredText(req.body.title, "Título", 160);
  const body = requiredText(req.body.body, "Mensagem", 4000);
  let users;
  if (req.body.target === "all") {
    users = result(await supabase.from("profiles").select("id").eq("role", "client"));
  } else {
    if (typeof req.body.userId !== "string") throw new HttpError(400, "Seleciona um cliente.");
    users = result(await supabase.from("profiles").select("id").eq("id", req.body.userId).eq("role", "client"));
  }
  if (!users.length) throw new HttpError(404, "Não foram encontrados destinatários.");
  const rows = result(await supabase.from("notifications").insert(users.map((user) => ({
    user_id: user.id, title, body
  })).slice(0, 1000)).select());
  res.status(201).json(rows.map(mapNotification));
});

app.patch("/api/admin/messages/:id/reply", optionalAuth, requireAuth, requireAdmin, async (req, res) => {
  const reply = requiredText(req.body.reply, "Resposta", 4000);
  const row = result(await supabase.from("messages")
    .update({ reply, read: true })
    .eq("id", req.params.id)
    .select().single());
  await createNotification(row.user_id, "Resposta da BarbeariaLux", "A administração respondeu à tua mensagem.");
  const profile = result(await supabase.from("profiles").select("*").eq("id", row.user_id).single());
  res.json(mapMessage(row, { [profile.id]: mapProfile(profile) }));
});

app.post("/api/admin/services", optionalAuth, requireAuth, requireAdmin, async (req, res) => {
  const row = result(await supabase.from("services").insert(serviceInput(req.body)).select().single());
  res.status(201).json(mapService(row));
});

app.patch("/api/admin/services/:id", optionalAuth, requireAuth, requireAdmin, async (req, res) => {
  const row = result(await supabase.from("services").update(serviceInput(req.body))
    .eq("id", req.params.id).select().single());
  res.json(mapService(row));
});

app.post("/api/admin/faqs", optionalAuth, requireAuth, requireAdmin, async (req, res) => {
  const row = result(await supabase.from("faqs").insert(faqInput(req.body)).select().single());
  res.status(201).json({ id: row.id, q: row.question, a: row.answer });
});

app.patch("/api/admin/faqs/:id", optionalAuth, requireAuth, requireAdmin, async (req, res) => {
  const row = result(await supabase.from("faqs").update(faqInput(req.body))
    .eq("id", req.params.id).select().single());
  res.json({ id: row.id, q: row.question, a: row.answer });
});

app.delete("/api/admin/faqs/:id", optionalAuth, requireAuth, requireAdmin, async (req, res) => {
  result(await supabase.from("faqs").delete().eq("id", req.params.id));
  res.status(204).end();
});

app.patch("/api/admin/settings", optionalAuth, requireAuth, requireAdmin, async (req, res) => {
  const fields = ["name", "tagline", "address", "phone", "whatsapp", "email", "instagram", "facebook", "hours", "announcement"];
  const updates = {};
  for (const field of fields) {
    if (typeof req.body[field] === "string") updates[field] = req.body[field].trim().slice(0, 500);
  }
  const row = result(await supabase.from("shop_settings").update(updates).eq("id", 1).select().single());
  res.json(mapSettings(row));
});

app.post("/api/admin/users", optionalAuth, requireAuth, requireSuperAdmin, async (req, res) => {
  const name = requiredText(req.body.name, "Nome", 120);
  const email = requiredText(req.body.email, "Email", 254).toLowerCase();
  const password = requiredText(req.body.password, "Palavra-passe", 128);
  const phone = typeof req.body.phone === "string" ? req.body.phone.trim().slice(0, 40) : "";
  const role = req.body.role === "super_admin" ? "super_admin" : "admin";
  if (password.length < 8) throw new HttpError(400, "A palavra-passe deve ter pelo menos 8 caracteres.");
  const created = await supabase.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { name, phone }
  });
  if (created.error) throw new HttpError(400, created.error.message);
  const profile = result(await supabase.from("profiles").update({ name, email, phone, role })
    .eq("id", created.data.user.id).select().single());
  res.status(201).json(mapProfile(profile));
});

app.delete("/api/admin/users/:id", optionalAuth, requireAuth, requireSuperAdmin, async (req, res) => {
  if (req.params.id === req.user.id) throw new HttpError(400, "Não podes remover a tua própria conta.");
  const target = result(await supabase.from("profiles").select("role").eq("id", req.params.id).single());
  if (target.role === "super_admin") throw new HttpError(403, "Não é permitido remover outro super administrador.");
  const deleted = await supabase.auth.admin.deleteUser(req.params.id);
  if (deleted.error) throw new HttpError(500, "Não foi possível remover o administrador.");
  res.status(204).end();
});

function serviceInput(body) {
  const price = Number(body.price);
  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, "O preço deve ser um valor válido.");
  let image = "";
  if (typeof body.image === "string" && body.image.trim()) {
    try {
      const url = new URL(body.image);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error("invalid protocol");
      image = url.href;
    } catch {
      throw new HttpError(400, "Indica um URL de imagem válido.");
    }
  }
  return {
    name: requiredText(body.name, "Nome do serviço", 120),
    description: typeof body.description === "string" ? body.description.trim().slice(0, 1000) : "",
    price,
    image,
    featured: Boolean(body.featured),
    active: body.active === undefined ? true : Boolean(body.active)
  };
}

function mapService(row) {
  return {
    id: row.id, name: row.name, description: row.description, price: Number(row.price),
    image: row.image, featured: row.featured, active: row.active
  };
}

function faqInput(body) {
  return {
    question: requiredText(body.q, "Pergunta", 500),
    answer: requiredText(body.a, "Resposta", 4000)
  };
}

app.use("/api", (_req, res) => res.status(404).json({ error: "Rota da API não encontrada." }));
app.get(["/", "/index.html"], (_req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.use("/css", express.static(path.join(__dirname, "css"), { index: false }));
app.use("/js", express.static(path.join(__dirname, "js"), { index: false }));
app.use((error, _req, res, _next) => {
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  res.status(status).json({
    error: status === 500 ? "Ocorreu um erro no servidor. Tenta novamente." : error.message
  });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`BarbeariaLux disponível em http://localhost:${port}`));
