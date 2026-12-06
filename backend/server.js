import "dotenv/config";

import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import multer from "multer";
import { createClient } from "@supabase/supabase-js";
import { z, ZodError } from "zod";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { randomUUID } from "node:crypto";

const productFields = {
  nome: z.string().trim().min(1).max(120),
  preco: z.coerce.number().finite().min(0),
  categoria: z.string().trim().min(1).max(80),
  imagem: z.string().url().max(2048).nullable().optional(),
  descricao: z.string().trim().max(5000).default(""),
  localizacao: z.string().trim().max(100).default(""),
};

const productSchema = z.object(productFields);
const productPatchSchema = z.object(productFields).partial();
const categorySchema = z.object({
  nome: z.string().trim().min(1).max(80),
  imagem: z.string().url().max(2048).nullable().optional(),
});
const faqSchema = z.object({
  pergunta: z.string().trim().min(1).max(240),
  resposta: z.string().trim().min(1).max(5000),
});
const promotionSchema = z.object({
  titulo: z.string().trim().min(1).max(120),
  resumo: z.string().trim().min(1).max(240),
  descricao: z.string().trim().min(1).max(5000),
});
const siteSettingsSchema = z.object({
  siteName: z.string().trim().min(1).max(120),
  contactPhone: z.string().trim().max(40),
  contactEmail: z.union([z.string().trim().email().max(254), z.literal("")]),
  location: z.string().trim().max(500),
  currentPassword: z.string().min(1).max(200),
});
const customerSignupSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200),
});
const adminSignupSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200),
  role: z.enum(["admin", "superadmin"]),
});
const customerProfileSchema = z.object({
  nome: z.string().trim().min(2).max(120),
  contacto: z.string().trim().max(40),
  currentPassword: z.string().min(1).max(200),
});
const customerEmailSchema = z.object({
  email: z.string().trim().email().max(254),
  currentPassword: z.string().min(1).max(200),
});
const customerBlockSchema = z.object({
  motivo: z.string().trim().min(5).max(1000),
});
const customerMessageSchema = z.object({
  categoria: z.enum(["duvida", "reclamacao", "outro"]),
  assunto: z.string().trim().min(3).max(160),
  mensagem: z.string().trim().min(5).max(5000),
});
const customerIdSchema = z.string().uuid();
const orderSchema = z.object({
  cliente: z.string().trim().min(1).max(120),
  contacto: z.string().trim().min(3).max(40),
  morada: z.string().trim().min(1).max(500),
  itens: z.array(
    z.object({
      produto_id: z.string().uuid(),
      quantidade: z.number().int().min(1).max(100),
    }),
  ).min(1).max(50),
});
const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
});
const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(8).max(200),
});
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const imageMimeExtensions = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

function requireEnvironment() {
  const required = [
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ];
  const missing = required.filter((name) => !process.env[name]);

  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
}

function toProduct(row) {
  return {
    id: row.id,
    nome: row.name,
    preco: Number(row.price),
    categoria: row.category,
    imagem: row.image_url,
    descricao: row.description,
    localizacao: row.location,
  };
}

function toCategory(row) {
  return { id: row.id, nome: row.name, imagem: row.image_url };
}

function toFaq(row) {
  return { id: row.id, pergunta: row.question, resposta: row.answer };
}

function toPromotion(row) {
  return {
    id: row.id,
    titulo: row.title,
    resumo: row.summary,
    descricao: row.description,
    dismissed: row.dismissed,
    active: row.active,
  };
}

function toSiteSettings(row) {
  return {
    siteName: row.site_name,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    location: row.location,
  };
}

function toCustomerProfile(row, user) {
  return {
    id: user.id,
    nome: row.full_name,
    email: user.email,
    contacto: row.contact_phone,
    introducaoConcluida: row.onboarding_completed,
    notificacoesLidasEm: row.notifications_read_at,
    bloqueado: row.is_blocked === true,
    motivoBloqueio: row.block_reason || "",
  };
}

function normalizeCustomerName(user) {
  const candidate = user?.user_metadata?.name || user?.email?.split("@")[0] || "Cliente";
  const trimmed = String(candidate).trim();
  return trimmed.length >= 2 ? trimmed.slice(0, 120) : "Cliente";
}

function toCustomerMessage(row) {
  return {
    id: row.id,
    categoria: row.category,
    assunto: row.subject,
    mensagem: row.message,
    resposta: row.response,
    estado: row.status,
    criado_em: row.created_at,
    respondido_em: row.responded_at,
  };
}

function toOrder(row) {
  return {
    id: row.id,
    clienteId: row.customer_user_id || null,
    cliente: row.customer_name,
    contacto: row.contact_phone,
    morada: row.address,
    itens: row.items,
    total: Number(row.total),
    estado: row.status,
    criado_em: row.created_at,
  };
}

function databaseError(res, error, action) {
  if (error.code === "PGRST116") {
    return res.status(404).json({ error: "Registo não encontrado." });
  }
  if (error.code === "23505") {
    return res.status(409).json({ error: "Já existe um registo com esses dados." });
  }
  if (error.code === "23503") {
    return res.status(409).json({ error: "O registo está associado a outros dados." });
  }

  console.error(`${action}:`, error.message);
  return res.status(500).json({ error: "Não foi possível concluir a operação." });
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function ensureAdminRole(user) {
  return ["admin", "superadmin"].includes(user?.app_metadata?.role);
}

export function createApp({ supabase, authClient }) {
  const app = express();
  const allowedOrigins = [
    ...(process.env.CORS_ORIGIN || "http://localhost:5500,http://127.0.0.1:5500").split(","),
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "",
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "",
  ]
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origem não autorizada pelo CORS."));
    },
  }));
  app.use(express.json({ limit: "100kb" }));

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Demasiadas tentativas. Tente novamente mais tarde." },
  });
  const orderLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Demasiados pedidos. Tente novamente mais tarde." },
  });
  const customerAuthLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Demasiadas tentativas. Tente novamente mais tarde." },
  });
  const customerMessageLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Demasiadas mensagens. Tente novamente mais tarde." },
  });
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 4 * 1024 * 1024, files: 1 },
    fileFilter(_req, file, callback) {
      if (!imageMimeExtensions.has(file.mimetype)) {
        return callback(new Error("Formato de imagem não suportado."));
      }
      return callback(null, true);
    },
  });

  async function requireAdmin(req, res, next) {
    const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) {
      return res.status(401).json({ error: "Autenticação necessária." });
    }

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      return res.status(401).json({ error: "Sessão inválida ou expirada." });
    }
    if (!ensureAdminRole(data.user)) {
      return res.status(403).json({ error: "Acesso reservado ao administrador." });
    }

    req.adminUser = data.user;
    return next();
  }

  async function requireCustomer(req, res, next) {
    const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) {
      return res.status(401).json({ error: "Inicie sessão na sua conta de cliente." });
    }

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      return res.status(401).json({ error: "Sessão inválida ou expirada." });
    }
    if (["admin", "superadmin"].includes(data.user.app_metadata?.role)) {
      return res.status(403).json({ error: "Esta área é reservada a contas de cliente." });
    }

    req.customerUser = data.user;
    return next();
  }

  async function confirmCustomerPassword(user, password) {
    const { data, error } = await authClient.auth.signInWithPassword({
      email: user.email,
      password,
    });
    return !error && data.user?.id === user.id;
  }

  async function getCustomerProfile(user) {
    const { data, error } = await supabase.from("customer_profiles")
      .select("user_id,full_name,contact_phone,onboarding_completed,notifications_read_at,is_blocked,block_reason")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) return { data: null, error };
    if (data) return { data, error: null };

    return supabase.from("customer_profiles").insert({
      user_id: user.id,
      full_name: normalizeCustomerName(user),
    }).select("user_id,full_name,contact_phone,onboarding_completed,notifications_read_at,is_blocked,block_reason").single();
  }

  async function requireActiveCustomer(req, res, next) {
    const { data: profile, error } = await getCustomerProfile(req.customerUser);
    if (error) return databaseError(res, error, "Read customer access status");
    if (profile.is_blocked) {
      return res.status(403).json({
        error: "A sua conta está bloqueada. Pode consultar os produtos e contactar a equipa para resolver a situação.",
        bloqueado: true,
        motivo: profile.block_reason || "",
      });
    }
    req.customerProfile = profile;
    return next();
  }

  function customerSessionResponse(user, session) {
    return {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at,
      utilizador: {
        id: user.id,
        nome: normalizeCustomerName(user),
        email: user.email,
      },
    };
  }

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/admin/me", requireAdmin, (req, res) => {
    res.json({
      id: req.adminUser.id,
      email: req.adminUser.email,
      role: req.adminUser.app_metadata.role,
    });
  });

  app.get("/api/settings", asyncRoute(async (_req, res) => {
    const { data, error } = await supabase.from("site_settings")
      .select("site_name,contact_phone,contact_email,location")
      .eq("id", true)
      .single();

    if (error) return databaseError(res, error, "Read site settings");
    return res.json(toSiteSettings(data));
  }));

  app.put("/api/admin/settings", requireAdmin, asyncRoute(async (req, res) => {
    const input = siteSettingsSchema.parse(req.body);
    const { data: currentSession, error: loginError } = await authClient.auth.signInWithPassword({
      email: req.adminUser.email,
      password: input.currentPassword,
    });

    if (loginError || currentSession.user?.id !== req.adminUser.id) {
      return res.status(401).json({ error: "A palavra-passe atual está incorreta." });
    }
    if (!ensureAdminRole(currentSession.user)) {
      return res.status(403).json({ error: "Acesso reservado ao administrador." });
    }

    const { data, error } = await supabase.from("site_settings").upsert({
      id: true,
      site_name: input.siteName,
      contact_phone: input.contactPhone,
      contact_email: input.contactEmail,
      location: input.location,
    }).select("site_name,contact_phone,contact_email,location").single();

    if (error) return databaseError(res, error, "Update site settings");
    return res.json(toSiteSettings(data));
  }));

  app.post("/api/admin/login", loginLimiter, asyncRoute(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const { data, error } = await authClient.auth.signInWithPassword({ email, password });

    if (error || !data.user || !data.session) {
      return res.status(401).json({ error: "Email ou palavra-passe inválidos." });
    }
    if (!ensureAdminRole(data.user)) {
      return res.status(403).json({ error: "Acesso reservado ao administrador." });
    }

    return res.json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
      utilizador: { id: data.user.id, email: data.user.email },
    });
  }));

  app.post("/api/admin/admins", requireAdmin, asyncRoute(async (req, res) => {
    if (req.adminUser.app_metadata?.role !== "superadmin") {
      return res.status(403).json({ error: "Apenas um superadministrador pode criar contas administrativas." });
    }
    const input = adminSignupSchema.parse(req.body);
    const { data, error } = await supabase.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { name: input.nome },
      app_metadata: { role: input.role },
    });
    if (error) {
      if (error.code === "email_exists" || error.code === "user_already_exists") {
        return res.status(409).json({ error: "Já existe uma conta com este email." });
      }
      console.error("Create administrative account:", error.message);
      return res.status(500).json({ error: "Não foi possível criar a conta administrativa." });
    }
    return res.status(201).json({
      id: data.user.id,
      nome: data.user.user_metadata?.name || input.nome,
      email: data.user.email,
      role: data.user.app_metadata?.role || input.role,
    });
  }));

  app.post("/api/admin/password", requireAdmin, asyncRoute(async (req, res) => {
    const { currentPassword, newPassword } = passwordSchema.parse(req.body);
    const { data: currentSession, error: loginError } = await authClient.auth.signInWithPassword({
      email: req.adminUser.email,
      password: currentPassword,
    });

    if (loginError || currentSession.user?.id !== req.adminUser.id) {
      return res.status(401).json({ error: "A palavra-passe atual está incorreta." });
    }
    if (!ensureAdminRole(currentSession.user)) {
      return res.status(403).json({ error: "Acesso reservado ao administrador." });
    }

    const { error } = await supabase.auth.admin.updateUserById(req.adminUser.id, {
      password: newPassword,
    });
    if (error) {
      console.error("Admin password update:", error.message);
      return res.status(500).json({ error: "Não foi possível alterar a palavra-passe." });
    }

    return res.json({ message: "Palavra-passe alterada com sucesso." });
  }));

  app.get("/api/admin/customers", requireAdmin, asyncRoute(async (_req, res) => {
    const users = [];
    for (let page = 1; ; page += 1) {
      const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) {
        console.error("List customer accounts:", error.message);
        return res.status(500).json({ error: "Não foi possível carregar as contas de clientes." });
      }
      const pageUsers = data.users.filter((user) =>
        !["admin", "superadmin"].includes(user.app_metadata?.role),
      );
      users.push(...pageUsers);
      if (data.users.length < 1000) break;
    }

    const { data: profiles, error } = await supabase.from("customer_profiles")
      .select("user_id,full_name,contact_phone,is_blocked,block_reason,blocked_at");
    if (error) return databaseError(res, error, "List customer profiles");
    const profilesByUser = new Map(profiles.map((profile) => [profile.user_id, profile]));
    return res.json(users.map((user) => {
      const profile = profilesByUser.get(user.id);
      return {
        id: user.id,
        nome: profile?.full_name || user.user_metadata?.name || user.email?.split("@")[0] || "Cliente",
        email: user.email || "",
        contacto: profile?.contact_phone || "",
        criadoEm: user.created_at || "",
        bloqueado: profile?.is_blocked === true,
        motivoBloqueio: profile?.block_reason || "",
        bloqueadoEm: profile?.blocked_at || "",
      };
    }));
  }));

  app.patch("/api/admin/customers/:id/block", requireAdmin, asyncRoute(async (req, res) => {
    const customerId = customerIdSchema.parse(req.params.id);
    const { motivo } = customerBlockSchema.parse(req.body);
    const { data: userResult, error: userError } = await supabase.auth.admin.getUserById(customerId);
    if (userError) {
      console.error("Find customer to block:", userError.message);
      return res.status(500).json({ error: "Não foi possível validar a conta do cliente." });
    }
    const user = userResult.user;
    if (!user || ["admin", "superadmin"].includes(user.app_metadata?.role)) {
      return res.status(404).json({ error: "Conta de cliente não encontrada." });
    }
    const { data: current, error: profileError } = await getCustomerProfile(user);
    if (profileError) return databaseError(res, profileError, "Read customer before blocking");
    const blockedAt = new Date().toISOString();
    const { error } = await supabase.from("customer_profiles").upsert({
      user_id: customerId,
      full_name: current.full_name,
      contact_phone: current.contact_phone,
      is_blocked: true,
      block_reason: motivo,
      blocked_at: blockedAt,
      blocked_by: req.adminUser.id,
    }, { onConflict: "user_id" });
    if (error) return databaseError(res, error, "Block customer");
    return res.json({ id: customerId, bloqueado: true, motivoBloqueio: motivo, bloqueadoEm: blockedAt });
  }));

  app.delete("/api/admin/customers/:id/block", requireAdmin, asyncRoute(async (req, res) => {
    const customerId = customerIdSchema.parse(req.params.id);
    const { error } = await supabase.from("customer_profiles")
      .update({ is_blocked: false, block_reason: null, blocked_at: null, blocked_by: null })
      .eq("user_id", customerId)
      .select("user_id")
      .single();
    if (error) return databaseError(res, error, "Unblock customer");
    return res.status(204).end();
  }));

  app.post("/api/customer/signup", customerAuthLimiter, asyncRoute(async (req, res) => {
    const input = customerSignupSchema.parse(req.body);
    const { data, error } = await authClient.auth.signUp({
      email: input.email,
      password: input.password,
      options: { data: { name: input.nome } },
    });

    if (error || !data.user) {
      return res.status(400).json({ error: error?.message || "Não foi possível criar a conta." });
    }
    if (!data.session) {
      return res.status(201).json({
        message: "Conta criada. Verifique o seu email para a confirmar e iniciar sessão.",
      });
    }
    return res.status(201).json(customerSessionResponse(data.user, data.session));
  }));

  app.post("/api/customer/login", customerAuthLimiter, asyncRoute(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const { data, error } = await authClient.auth.signInWithPassword(input);
    if (error || !data.user || !data.session) {
      return res.status(401).json({ error: "Email ou palavra-passe inválidos." });
    }
    if (["admin", "superadmin"].includes(data.user.app_metadata?.role)) {
      return res.status(403).json({ error: "Utilize o acesso de administrador." });
    }
    return res.json(customerSessionResponse(data.user, data.session));
  }));

  app.post("/api/customer/refresh", customerAuthLimiter, asyncRoute(async (req, res) => {
    const { refresh_token: refreshToken } = z.object({
      refresh_token: z.string().min(1).max(2048),
    }).parse(req.body);
    const { data, error } = await authClient.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.user || !data.session) {
      return res.status(401).json({ error: "A sessão expirou. Inicie sessão novamente." });
    }
    if (["admin", "superadmin"].includes(data.user.app_metadata?.role)) {
      return res.status(403).json({ error: "Utilize o acesso de administrador." });
    }
    return res.json(customerSessionResponse(data.user, data.session));
  }));

  app.get("/api/customer/profile", requireCustomer, asyncRoute(async (req, res) => {
    const { data, error } = await getCustomerProfile(req.customerUser);
    if (error) return databaseError(res, error, "Read customer profile");
    return res.json(toCustomerProfile(data, req.customerUser));
  }));

  app.patch("/api/customer/profile", requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const input = customerProfileSchema.parse(req.body);
    if (!await confirmCustomerPassword(req.customerUser, input.currentPassword)) {
      return res.status(401).json({ error: "A palavra-passe atual está incorreta." });
    }

    const { data: profile, error: profileError } = await getCustomerProfile(req.customerUser);
    if (profileError) return databaseError(res, profileError, "Read customer profile before update");
    const { data, error } = await supabase.from("customer_profiles")
      .update({ full_name: input.nome, contact_phone: input.contacto })
      .eq("user_id", req.customerUser.id)
      .select("user_id,full_name,contact_phone,onboarding_completed,notifications_read_at,is_blocked,block_reason")
      .single();

    if (error) return databaseError(res, error, "Update customer profile");
    const { error: authError } = await supabase.auth.admin.updateUserById(req.customerUser.id, {
      user_metadata: { ...(req.customerUser.user_metadata || {}), name: input.nome },
    });
    if (authError) {
      console.error("Update customer display name:", authError.message);
      return res.status(500).json({ error: "O perfil foi guardado, mas não foi possível atualizar o nome da conta." });
    }
    return res.json(toCustomerProfile(data, {
      ...req.customerUser,
      user_metadata: { ...(req.customerUser.user_metadata || {}), name: input.nome },
    }));
  }));

  app.post("/api/customer/email-change", requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const input = customerEmailSchema.parse(req.body);
    if (!await confirmCustomerPassword(req.customerUser, input.currentPassword)) {
      return res.status(401).json({ error: "A palavra-passe atual está incorreta." });
    }
    const supabaseUrl = process.env.SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      console.error("Request customer email change: Supabase Auth configuration is missing.");
      return res.status(503).json({ error: "A verificação do email não está configurada." });
    }

    const response = await fetch(new URL("/auth/v1/user", supabaseUrl), {
      method: "PUT",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${req.headers.authorization.match(/^Bearer\s+(.+)$/i)[1]}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: input.email }),
    });
    const result = await response.json();
    if (!response.ok) {
      return res.status(response.status === 422 ? 409 : 400).json({
        error: result.msg || result.message || "Não foi possível solicitar a alteração do email.",
      });
    }
    return res.json({
      message: "Pedido de alteração enviado. Confirme o novo email através da mensagem de verificação.",
    });
  }));

  app.post("/api/customer/password", requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const input = passwordSchema.parse(req.body);
    if (!await confirmCustomerPassword(req.customerUser, input.currentPassword)) {
      return res.status(401).json({ error: "A palavra-passe atual está incorreta." });
    }
    const { error } = await supabase.auth.admin.updateUserById(req.customerUser.id, {
      password: input.newPassword,
    });
    if (error) return databaseError(res, error, "Change customer password");
    return res.json({ message: "Palavra-passe alterada com sucesso." });
  }));

  app.post("/api/customer/onboarding/complete", requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const { data: profile, error: profileError } = await getCustomerProfile(req.customerUser);
    if (profileError) return databaseError(res, profileError, "Read customer profile before onboarding");
    const { error } = await supabase.from("customer_profiles")
      .update({ onboarding_completed: true })
      .eq("user_id", req.customerUser.id);
    if (error) return databaseError(res, error, "Complete customer onboarding");
    return res.json({ concluida: true });
  }));

  app.get("/api/customer/favorites", requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const { data, error } = await supabase.from("customer_favorites")
      .select("product_id")
      .eq("user_id", req.customerUser.id)
      .order("created_at", { ascending: false });
    if (error) return databaseError(res, error, "List customer favorites");
    return res.json(data.map((favorite) => favorite.product_id));
  }));

  app.put("/api/customer/favorites/:productId", requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const productId = customerIdSchema.parse(req.params.productId);
    const { data: product, error: productError } = await supabase.from("products")
      .select("id")
      .eq("id", productId)
      .eq("active", true)
      .maybeSingle();
    if (productError) return databaseError(res, productError, "Check favorite product");
    if (!product) return res.status(404).json({ error: "Produto não encontrado ou indisponível." });

    const { error } = await supabase.from("customer_favorites").upsert({
      user_id: req.customerUser.id,
      product_id: productId,
    }, { onConflict: "user_id,product_id" });
    if (error) return databaseError(res, error, "Save customer favorite");
    return res.status(204).end();
  }));

  app.delete("/api/customer/favorites/:productId", requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const productId = customerIdSchema.parse(req.params.productId);
    const { error } = await supabase.from("customer_favorites").delete()
      .eq("user_id", req.customerUser.id)
      .eq("product_id", productId);
    if (error) return databaseError(res, error, "Remove customer favorite");
    return res.status(204).end();
  }));

  app.get("/api/customer/notifications", requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const { data: profile, error: profileError } = await getCustomerProfile(req.customerUser);
    if (profileError) return databaseError(res, profileError, "Read customer notifications profile");
    const [messageResult, promotionResult] = await Promise.all([
      supabase.from("support_messages")
        .select("id,subject,response,responded_at,created_at")
        .eq("user_id", req.customerUser.id)
        .not("response", "is", null)
        .order("responded_at", { ascending: false }),
      supabase.from("promotions")
        .select("id,title,summary,created_at")
        .eq("active", true)
        .order("created_at", { ascending: false }),
    ]);
    if (messageResult.error) return databaseError(res, messageResult.error, "List customer reply notifications");
    if (promotionResult.error) return databaseError(res, promotionResult.error, "List promotion notifications");

    const readAt = profile.notifications_read_at ? new Date(profile.notifications_read_at).getTime() : 0;
    const notifications = [
      ...messageResult.data.map((message) => ({
        id: `reply-${message.id}`,
        tipo: "resposta",
        titulo: `Resposta: ${message.subject}`,
        descricao: message.response,
        criado_em: message.responded_at || message.created_at,
        link: "suporte",
      })),
      ...promotionResult.data.map((promotion) => ({
        id: `promotion-${promotion.id}`,
        tipo: "promocao",
        titulo: promotion.title,
        descricao: promotion.summary,
        criado_em: promotion.created_at,
        link: "promocoes",
      })),
    ].map((notification) => ({
      ...notification,
      lida: new Date(notification.criado_em).getTime() <= readAt,
    })).sort((left, right) => new Date(right.criado_em) - new Date(left.criado_em));

    return res.json(notifications);
  }));

  app.post("/api/customer/notifications/read", requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const { data: profile, error: profileError } = await getCustomerProfile(req.customerUser);
    if (profileError) return databaseError(res, profileError, "Read customer notifications profile");
    const { error } = await supabase.from("customer_profiles")
      .update({ notifications_read_at: new Date().toISOString() })
      .eq("user_id", req.customerUser.id);
    if (error) return databaseError(res, error, "Mark customer notifications read");
    return res.json({ lidas: true });
  }));

  app.get("/api/customer/messages", requireCustomer, asyncRoute(async (req, res) => {
    const { data, error } = await supabase.from("support_messages")
      .select("id,category,subject,message,response,status,created_at,responded_at")
      .eq("user_id", req.customerUser.id)
      .order("created_at", { ascending: false });
    if (error) return databaseError(res, error, "List customer messages");
    return res.json(data.map(toCustomerMessage));
  }));

  app.post("/api/customer/messages", requireCustomer, customerMessageLimiter, asyncRoute(async (req, res) => {
    const input = customerMessageSchema.parse(req.body);
    const { data: profile, error: profileError } = await getCustomerProfile(req.customerUser);
    if (profileError) return databaseError(res, profileError, "Read customer status before creating a message");
    if (profile.is_blocked && !["duvida", "reclamacao"].includes(input.categoria)) {
      return res.status(403).json({
        error: "Contas bloqueadas só podem enviar dúvidas ou reclamações.",
        bloqueado: true,
        motivo: profile.block_reason || "",
      });
    }
    const { data, error } = await supabase.from("support_messages").insert({
      user_id: req.customerUser.id,
      customer_name: req.customerUser.user_metadata?.name || req.customerUser.email,
      customer_email: req.customerUser.email,
      category: input.categoria,
      subject: input.assunto,
      message: input.mensagem,
    }).select("id,category,subject,message,response,status,created_at,responded_at").single();
    if (error) return databaseError(res, error, "Create customer message");
    return res.status(201).json(toCustomerMessage(data));
  }));

  app.get("/api/faqs", asyncRoute(async (_req, res) => {
    const { data, error } = await supabase.from("faqs")
      .select("id,question,answer")
      .eq("active", true)
      .order("created_at", { ascending: true });

    if (error) return databaseError(res, error, "List FAQs");
    return res.json(data.map(toFaq));
  }));

  app.post("/api/admin/faqs", requireAdmin, asyncRoute(async (req, res) => {
    const input = faqSchema.parse(req.body);
    const { data, error } = await supabase.from("faqs").insert({
      question: input.pergunta,
      answer: input.resposta,
    }).select("id,question,answer").single();

    if (error) return databaseError(res, error, "Create FAQ");
    return res.status(201).json(toFaq(data));
  }));

  app.delete("/api/admin/faqs/:id", requireAdmin, asyncRoute(async (req, res) => {
    const { error } = await supabase.from("faqs")
      .update({ active: false })
      .eq("id", req.params.id)
      .eq("active", true)
      .select("id")
      .single();

    if (error) return databaseError(res, error, "Deactivate FAQ");
    return res.status(204).end();
  }));

  app.get("/api/promotions", asyncRoute(async (_req, res) => {
    const { data, error } = await supabase.from("promotions")
      .select("id,title,summary,description,dismissed,active")
      .eq("active", true)
      .order("created_at", { ascending: false });

    if (error) return databaseError(res, error, "Read current promotion");
    const promotion = data[0];
    return res.json(promotion && !promotion.dismissed ? toPromotion(promotion) : null);
  }));

  app.get("/api/promotions/all", asyncRoute(async (_req, res) => {
    const { data, error } = await supabase.from("promotions")
      .select("id,title,summary,description,dismissed,active,created_at")
      .eq("active", true)
      .order("created_at", { ascending: false });
    if (error) return databaseError(res, error, "List public promotions");
    return res.json(data.map(toPromotion));
  }));

  app.get("/api/admin/promotions", requireAdmin, asyncRoute(async (_req, res) => {
    const { data, error } = await supabase.from("promotions")
      .select("id,title,summary,description,dismissed,active")
      .order("created_at", { ascending: false });

    if (error) return databaseError(res, error, "List promotions");
    return res.json(data.map(toPromotion));
  }));

  app.post("/api/admin/promotions", requireAdmin, asyncRoute(async (req, res) => {
    const input = promotionSchema.parse(req.body);
    const { data, error } = await supabase.from("promotions").insert({
      title: input.titulo,
      summary: input.resumo,
      description: input.descricao,
    }).select("id,title,summary,description,dismissed,active").single();

    if (error) return databaseError(res, error, "Create promotion");
    return res.status(201).json(toPromotion(data));
  }));

  app.patch("/api/promotions/:id/dismiss", asyncRoute(async (req, res) => {
    const { data, error } = await supabase.from("promotions")
      .update({ dismissed: true })
      .eq("id", req.params.id)
      .eq("active", true)
      .eq("dismissed", false)
      .select("id,title,summary,description,dismissed,active")
      .single();

    if (error) return databaseError(res, error, "Dismiss promotion");
    return res.json(toPromotion(data));
  }));

  app.delete("/api/admin/promotions/:id", requireAdmin, asyncRoute(async (req, res) => {
    const { error } = await supabase.from("promotions")
      .update({ active: false })
      .eq("id", req.params.id)
      .eq("active", true)
      .select("id")
      .single();

    if (error) return databaseError(res, error, "Deactivate promotion");
    return res.status(204).end();
  }));

  app.get("/api/products", asyncRoute(async (_req, res) => {
    const { data, error } = await supabase
      .from("products")
      .select("id,name,price,category,image_url,description,location")
      .eq("active", true)
      .order("created_at", { ascending: false });

    if (error) return databaseError(res, error, "List products");
    return res.json(data.map(toProduct));
  }));

  app.post("/api/admin/products", requireAdmin, asyncRoute(async (req, res) => {
    const input = productSchema.parse(req.body);
    const { data, error } = await supabase.from("products").insert({
      name: input.nome,
      price: input.preco,
      category: input.categoria,
      image_url: input.imagem || null,
      description: input.descricao,
      location: input.localizacao,
    }).select("id,name,price,category,image_url,description,location").single();

    if (error) return databaseError(res, error, "Create product");
    return res.status(201).json(toProduct(data));
  }));

  app.patch("/api/admin/products/:id", requireAdmin, asyncRoute(async (req, res) => {
    const input = productPatchSchema.parse(req.body);
    if (Object.keys(input).length === 0) {
      return res.status(400).json({ error: "Indique pelo menos um campo para atualizar." });
    }

    const fields = {
      nome: "name",
      preco: "price",
      categoria: "category",
      imagem: "image_url",
      descricao: "description",
      localizacao: "location",
    };
    const update = Object.fromEntries(
      Object.entries(input).map(([key, value]) => [fields[key], value]),
    );
    const { data, error } = await supabase.from("products")
      .update(update)
      .eq("id", req.params.id)
      .select("id,name,price,category,image_url,description,location")
      .single();

    if (error) return databaseError(res, error, "Update product");
    return res.json(toProduct(data));
  }));

  app.delete("/api/admin/products/:id", requireAdmin, asyncRoute(async (req, res) => {
    const { error } = await supabase.from("products")
      .update({ active: false })
      .eq("id", req.params.id)
      .eq("active", true)
      .select("id")
      .single();

    if (error) return databaseError(res, error, "Deactivate product");
    return res.status(204).end();
  }));

  app.get("/api/categories", asyncRoute(async (_req, res) => {
    const { data, error } = await supabase.from("categories")
      .select("id,name,image_url")
      .order("name");

    if (error) return databaseError(res, error, "List categories");
    return res.json(data.map(toCategory));
  }));

  app.post("/api/admin/categories", requireAdmin, asyncRoute(async (req, res) => {
    const input = categorySchema.parse(req.body);
    const { data, error } = await supabase.from("categories").insert({
      name: input.nome,
      image_url: input.imagem || null,
    }).select("id,name,image_url").single();

    if (error) return databaseError(res, error, "Create category");
    return res.status(201).json(toCategory(data));
  }));

  app.delete("/api/admin/categories/:id", requireAdmin, asyncRoute(async (req, res) => {
    const { error } = await supabase.from("categories")
      .delete()
      .eq("id", req.params.id)
      .select("id")
      .single();

    if (error) return databaseError(res, error, "Delete category");
    return res.status(204).end();
  }));

  app.post("/api/orders", orderLimiter, requireCustomer, requireActiveCustomer, asyncRoute(async (req, res) => {
    const input = orderSchema.parse(req.body);
    const productIds = [...new Set(input.itens.map((item) => item.produto_id))];
    const { data: products, error: productsError } = await supabase.from("products")
      .select("id,name,price,active")
      .in("id", productIds);

    if (productsError) return databaseError(res, productsError, "Read order products");
    const productsById = new Map(products.map((product) => [product.id, product]));
    if (input.itens.some((item) => !productsById.get(item.produto_id)?.active)) {
      return res.status(400).json({ error: "Um ou mais produtos não estão disponíveis." });
    }

    const items = input.itens.map((item) => {
      const product = productsById.get(item.produto_id);
      return {
        produto_id: product.id,
        nome: product.name,
        preco: Number(product.price),
        quantidade: item.quantidade,
      };
    });
    const total = items.reduce((sum, item) => sum + item.preco * item.quantidade, 0);
    const { data, error } = await supabase.from("orders").insert({
      customer_user_id: req.customerUser.id,
      customer_name: input.cliente,
      contact_phone: input.contacto,
      address: input.morada,
      items,
      total,
    }).select("*").single();

    if (error) return databaseError(res, error, "Create order");
    return res.status(201).json(toOrder(data));
  }));

  app.get("/api/admin/orders", requireAdmin, asyncRoute(async (req, res) => {
    const { data, error } = await supabase.from("orders")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) return databaseError(res, error, "List orders");
    return res.json(data.map(toOrder));
  }));

  app.patch("/api/admin/orders/:id/status", requireAdmin, asyncRoute(async (req, res) => {
    const { status } = z.object({
      status: z.enum(["pending", "confirmed", "completed", "cancelled"]),
    }).parse(req.body);
    const { data, error } = await supabase.from("orders")
      .update({ status })
      .eq("id", req.params.id)
      .select("*")
      .single();

    if (error) return databaseError(res, error, "Update order status");
    return res.json(toOrder(data));
  }));

  app.delete("/api/admin/orders/:id", requireAdmin, asyncRoute(async (req, res) => {
    const { error } = await supabase.from("orders")
      .delete()
      .eq("id", req.params.id)
      .select("id")
      .single();

    if (error) return databaseError(res, error, "Delete order");
    return res.status(204).end();
  }));

  app.get("/api/admin/reports/daily", requireAdmin, asyncRoute(async (req, res) => {
    const date = dateSchema.parse(req.query.date);
    const start = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== date) {
      return res.status(400).json({ error: "Data inválida. Use o formato AAAA-MM-DD." });
    }
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const { data, error } = await supabase.from("orders")
      .select("total,items,status")
      .gte("created_at", start.toISOString())
      .lt("created_at", end.toISOString())
      .neq("status", "cancelled");

    if (error) return databaseError(res, error, "Read daily report");
    return res.json({
      data,
      pedidos: data.length,
      total: data.reduce((sum, order) => sum + Number(order.total), 0),
      itens: data.flatMap((order) => order.items),
    });
  }));

  app.post(
    "/api/admin/uploads",
    requireAdmin,
    (req, res, next) => upload.single("imagem")(req, res, next),
    asyncRoute(async (req, res) => {
      if (!req.file) {
        return res.status(400).json({ error: "Selecione uma imagem para enviar." });
      }

      const extension = imageMimeExtensions.get(req.file.mimetype);
      const filePath = `${randomUUID()}.${extension}`;
      const { error } = await supabase.storage
        .from("product-images")
        .upload(filePath, req.file.buffer, {
          contentType: req.file.mimetype,
          upsert: false,
        });

      if (error) return databaseError(res, error, "Upload image");
      const { data } = supabase.storage.from("product-images").getPublicUrl(filePath);
      return res.status(201).json({ imagem: data.publicUrl });
    }),
  );

  app.use((error, _req, res, _next) => {
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: "Dados inválidos.",
        detalhes: error.issues.map((issue) => ({
          campo: issue.path.join("."),
          mensagem: issue.message,
        })),
      });
    }
    if (error instanceof multer.MulterError) {
      const message = error.code === "LIMIT_FILE_SIZE"
        ? "A imagem excede o limite de 4 MB."
        : "Não foi possível processar o ficheiro enviado.";
      return res.status(400).json({ error: message });
    }
    if (error.message === "Formato de imagem não suportado.") {
      return res.status(400).json({ error: error.message });
    }
    if (error.message === "Origem não autorizada pelo CORS.") {
      return res.status(403).json({ error: error.message });
    }

    console.error("Unhandled API error:", error);
    return res.status(500).json({ error: "Ocorreu um erro interno." });
  });

  return app;
}

export function createProductionApp() {
  requireEnvironment();

  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const authClient = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  return createApp({ supabase, authClient });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createProductionApp().listen(port, () => {
    console.log(`API pronta em http://localhost:${port}`);
  });
}
