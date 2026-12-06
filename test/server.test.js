import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "../backend/server.js";

const productId = "d2719a7e-f2c6-40da-a615-a0d6df4a9ae2";
const product = {
  id: productId,
  name: "Produto de teste",
  price: 2500,
  active: true,
};
const customerUser = {
  id: "a9e3b08a-363b-4d03-a5bb-f13b241d2201",
  email: "customer@example.com",
  user_metadata: { name: "Cliente de teste" },
  app_metadata: {},
};
const superAdminUser = {
  id: "super-admin-id",
  email: "superadmin@example.com",
  app_metadata: { role: "superadmin" },
};
const shortNameCustomer = {
  id: "short-name-customer-id",
  email: "a@example.com",
  user_metadata: { name: "A" },
  app_metadata: {},
};

let server;
let baseUrl;
let createdOrder;
let getUserCalls;
let faqId = 0;
let promotionId = 0;
const faqs = [];
const promotions = [];
const customerProfiles = [];
const customerFavorites = [];
const customerMessages = [];
const siteSettings = {
  id: true,
  site_name: "Bué de Alimentos",
  contact_phone: "+244 900 000 000",
  contact_email: "mercado@email.com",
  location: "Luanda - Angola",
};

const supabase = {
  auth: {
    admin: {
      updateUserById: async () => ({ error: null }),
      listUsers: async ({ page }) => ({
        data: { users: page === 1 ? [customerUser] : [] },
        error: null,
      }),
      getUserById: async (id) => ({
        data: { user: id === customerUser.id ? customerUser : null },
        error: null,
      }),
      createUser: async (input) => ({
        data: {
          user: {
            id: "created-admin-id",
            email: input.email,
            user_metadata: input.user_metadata,
            app_metadata: input.app_metadata,
          },
        },
        error: null,
      }),
    },
    getUser: async (token) => {
      getUserCalls += 1;
      if (token === "valid-admin-token") {
        return {
          data: { user: { id: "admin-id", email: "admin@example.com", app_metadata: { role: "admin" } } },
          error: null,
        };
      }
      if (token === "valid-superadmin-token") {
        return { data: { user: superAdminUser }, error: null };
      }
      if (token === "valid-customer-token") {
        return { data: { user: customerUser }, error: null };
      }
      if (token === "short-name-customer-token") {
        return { data: { user: shortNameCustomer }, error: null };
      }
      return { data: { user: null }, error: new Error("Invalid token") };
    },
  },
  from(table) {
    if (table === "site_settings") {
      let update;
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        upsert(value) {
          update = value;
          return this;
        },
        single: async () => {
          if (update) Object.assign(siteSettings, update);
          return { data: { ...siteSettings }, error: null };
        },
      };
    }

    if (["customer_profiles", "customer_favorites", "support_messages"].includes(table)) {
      const rows = table === "customer_profiles"
        ? customerProfiles
        : table === "customer_favorites" ? customerFavorites : customerMessages;
      let operation = "select";
      let value;
      const filters = {};
      const matching = () => rows.filter(row =>
        Object.entries(filters).every(([key, expected]) => key.startsWith("not-null:")
          ? row[key.slice("not-null:".length)] != null
          : row[key] === expected),
      );
      const execute = () => {
        if (operation === "insert") {
          const row = {
            ...value,
            id: `test-${rows.length + 1}`,
            ...(table === "customer_profiles" ? {
              contact_phone: "",
              onboarding_completed: false,
              notifications_read_at: "1970-01-01T00:00:00.000Z",
              is_blocked: false,
              block_reason: null,
              blocked_at: null,
              blocked_by: null,
            } : {}),
            created_at: new Date().toISOString(),
          };
          rows.push(row);
          return { data: row, error: null };
        }
        if (operation === "update") {
          matching().forEach(row => Object.assign(row, value));
          return { data: matching(), error: null };
        }
        if (operation === "upsert") {
          let row = matching()[0];
          if (!row) {
            row = {
              ...(table === "customer_profiles" ? {
                contact_phone: "",
                onboarding_completed: false,
                notifications_read_at: "1970-01-01T00:00:00.000Z",
                is_blocked: false,
                block_reason: null,
                blocked_at: null,
                blocked_by: null,
              } : {}),
              ...value,
              created_at: new Date().toISOString(),
            };
            rows.push(row);
          } else {
            Object.assign(row, value);
          }
          return { data: row, error: null };
        }
        if (operation === "delete") {
          const toDelete = matching();
          for (const row of toDelete) rows.splice(rows.indexOf(row), 1);
          return { data: toDelete, error: null };
        }
        return { data: matching(), error: null };
      };
      const query = {
        select() { return this; },
        eq(column, expected) { filters[column] = expected; return this; },
        not(column, operator, expected) {
          if (operator === "is" && expected === null) filters[`not-null:${column}`] = true;
          return this;
        },
        order(column, { ascending = true } = {}) {
          const result = execute();
          const ordered = result.data.slice().sort((left, right) => {
            const comparison = String(left[column]).localeCompare(String(right[column]));
            return ascending ? comparison : -comparison;
          });
          return Promise.resolve({ data: ordered, error: null });
        },
        maybeSingle() {
          const result = execute();
          return Promise.resolve({ data: result.data[0] || null, error: null });
        },
        single() {
          const result = execute();
          const row = Array.isArray(result.data) ? result.data[0] : result.data;
          return Promise.resolve(row ? { data: row, error: null } : { data: null, error: { code: "PGRST116" } });
        },
        insert(input) { operation = "insert"; value = input; return this; },
        update(input) { operation = "update"; value = input; return this; },
        upsert(input) {
          operation = "upsert";
          value = input;
          if (table === "customer_favorites" || table === "customer_profiles") {
            filters.user_id = input.user_id;
          }
          if (table === "customer_favorites") {
            filters.product_id = input.product_id;
          }
          return this;
        },
        delete() { operation = "delete"; return this; },
        then(resolve, reject) { return Promise.resolve(execute()).then(resolve, reject); },
      };
      return query;
    }

    if (table === "faqs" || table === "promotions") {
      const rows = table === "faqs" ? faqs : promotions;
      let operation = "select";
      let value;
      const filters = {};
      return {
        select() {
          return this;
        },
        eq(column, expected) {
          filters[column] = expected;
          return this;
        },
        order(column, { ascending = true } = {}) {
          const data = rows.filter(row =>
            Object.entries(filters).every(([key, expected]) => row[key] === expected),
          ).slice().sort((left, right) => {
            const comparison = String(left[column]).localeCompare(String(right[column]));
            return ascending ? comparison : -comparison;
          });
          return Promise.resolve({ data, error: null });
        },
        insert(input) {
          operation = "insert";
          value = input;
          return this;
        },
        update(input) {
          operation = "update";
          value = input;
          return this;
        },
        single: async () => {
          if (operation === "insert") {
            const id = table === "faqs" ? `faq-${++faqId}` : `promotion-${++promotionId}`;
            const row = {
              ...value,
              id,
              ...(table === "faqs" ? { active: true } : { dismissed: false, active: true }),
              created_at: new Date(Date.now() + (table === "faqs" ? faqId : promotionId)).toISOString(),
            };
            rows.push(row);
            return { data: row, error: null };
          }

          const row = rows.find(item =>
            Object.entries(filters).every(([key, expected]) => item[key] === expected),
          );
          if (!row) return { data: null, error: { code: "PGRST116" } };
          Object.assign(row, value);
          return { data: row, error: null };
        },
      };
    }

    if (table === "products") {
      return {
        select() {
          return this;
        },
        eq(column, expected) {
          this.filters = { ...(this.filters || {}), [column]: expected };
          return this;
        },
        maybeSingle: async function () {
          return { data: product.id === this.filters?.id && product.active === this.filters?.active ? { id: product.id } : null, error: null };
        },
        in: async () => ({ data: [product], error: null }),
      };
    }

    return {
      insert(value) {
        createdOrder = value;
        return this;
      },
      select() {
        return this;
      },
      single: async () => ({
        data: {
          ...createdOrder,
          id: "new-order-id",
          status: "pending",
          created_at: "2026-12-01T00:00:00.000Z",
        },
        error: null,
      }),
    };
  },
};

const authClient = {
  auth: {
    signInWithPassword: async ({ email, password }) => password === "valid-admin-password"
      ? {
          data: { user: { id: "admin-id", email: "admin@example.com", app_metadata: { role: "admin" } } },
          error: null,
        }
      : password === "valid-superadmin-password" && email === superAdminUser.email
        ? {
            data: { user: superAdminUser, session: {
              access_token: "valid-superadmin-token",
              refresh_token: "valid-superadmin-refresh",
              expires_at: 1893456000,
            } },
            error: null,
          }
      : password === "valid-customer-password" && email === customerUser.email
        ? {
            data: {
              user: customerUser,
              session: {
                access_token: "valid-customer-token",
                refresh_token: "valid-customer-refresh",
                expires_at: 1893456000,
              },
            },
            error: null,
          }
      : { data: {}, error: new Error("Invalid password") },
    signUp: async ({ email, options }) => ({
      data: {
        user: { ...customerUser, id: "new-customer-id", email, user_metadata: options.data },
        session: {
          access_token: "new-customer-token",
          refresh_token: "new-customer-refresh",
          expires_at: 1893456000,
        },
      },
      error: null,
    }),
    refreshSession: async ({ refresh_token: refreshToken }) => refreshToken === "valid-customer-refresh"
      ? {
          data: {
            user: customerUser,
            session: {
              access_token: "refreshed-customer-token",
              refresh_token: "rotated-customer-refresh",
              expires_at: 1893456000,
            },
          },
          error: null,
        }
      : { data: {}, error: new Error("Invalid refresh token") },
  },
};

before(async () => {
  getUserCalls = 0;
  server = createApp({ supabase, authClient }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test("health endpoint reports API status", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("admin endpoints reject requests without a token", async () => {
  const callsBefore = getUserCalls;
  const response = await fetch(`${baseUrl}/api/admin/orders`);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Autenticação necessária." });
  assert.equal(getUserCalls, callsBefore);
});

test("superadministrators can authenticate and access admin endpoints", async () => {
  const loginResponse = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: superAdminUser.email,
      password: "valid-superadmin-password",
    }),
  });
  assert.equal(loginResponse.status, 200);
  assert.equal((await loginResponse.json()).access_token, "valid-superadmin-token");

  const profileResponse = await fetch(`${baseUrl}/api/admin/me`, {
    headers: { authorization: "Bearer valid-superadmin-token" },
  });
  assert.equal(profileResponse.status, 200);
  assert.equal((await profileResponse.json()).role, "superadmin");

  const customersResponse = await fetch(`${baseUrl}/api/admin/customers`, {
    headers: { authorization: "Bearer valid-superadmin-token" },
  });
  assert.equal(customersResponse.status, 200);

  const settingsResponse = await fetch(`${baseUrl}/api/admin/settings`, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer valid-superadmin-token",
    },
    body: JSON.stringify({
      siteName: "Bué de Alimentos",
      contactPhone: "+244 900 000 000",
      contactEmail: "mercado@email.com",
      location: "Luanda - Angola",
      currentPassword: "valid-superadmin-password",
    }),
  });
  assert.equal(settingsResponse.status, 200);

  const createAdminResponse = await fetch(`${baseUrl}/api/admin/admins`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer valid-superadmin-token",
    },
    body: JSON.stringify({
      nome: "Novo Administrador",
      email: "novo-admin@example.com",
      password: "admin-password-123",
      role: "admin",
    }),
  });
  assert.equal(createAdminResponse.status, 201);
  assert.equal((await createAdminResponse.json()).role, "admin");

  const adminCreateResponse = await fetch(`${baseUrl}/api/admin/admins`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer valid-admin-token",
    },
    body: JSON.stringify({
      nome: "Outro Administrador",
      email: "outro-admin@example.com",
      password: "admin-password-123",
      role: "admin",
    }),
  });
  assert.equal(adminCreateResponse.status, 403);
});

test("customer profiles normalize short names to satisfy database constraints", async () => {
  const response = await fetch(`${baseUrl}/api/customer/profile`, {
    headers: { authorization: "Bearer short-name-customer-token" },
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).nome, "Cliente");
});

test("customer auth returns persistent sessions and refreshes access tokens", async () => {
  const loginResponse = await fetch(`${baseUrl}/api/customer/login`, {
    method: "POST",
    headers: {
    "content-type": "application/json",
    authorization: "Bearer valid-customer-token",
    },
    body: JSON.stringify({ email: customerUser.email, password: "valid-customer-password" }),
  });
  assert.equal(loginResponse.status, 200);
  const session = await loginResponse.json();
  assert.equal(session.access_token, "valid-customer-token");
  assert.equal(session.refresh_token, "valid-customer-refresh");
  assert.equal(session.utilizador.nome, "Cliente de teste");

  const signupResponse = await fetch(`${baseUrl}/api/customer/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ nome: "Novo Cliente", email: "novo@example.com", password: "password-123" }),
  });
  assert.equal(signupResponse.status, 201);
  assert.equal((await signupResponse.json()).refresh_token, "new-customer-refresh");

  const refreshResponse = await fetch(`${baseUrl}/api/customer/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refresh_token: "valid-customer-refresh" }),
  });
  assert.equal(refreshResponse.status, 200);
  assert.equal((await refreshResponse.json()).access_token, "refreshed-customer-token");
});

test("customer email change reauthenticates and requests Supabase verification", async () => {
  const originalFetch = globalThis.fetch;
  const originalSupabaseUrl = process.env.SUPABASE_URL;
  const originalAnonKey = process.env.SUPABASE_ANON_KEY;
  let authRequest;
  process.env.SUPABASE_URL = "https://supabase.example";
  process.env.SUPABASE_ANON_KEY = "test-anon-key";
  globalThis.fetch = async (url, options) => {
    if (String(url) === "https://supabase.example/auth/v1/user") {
      authRequest = { url: String(url), options };
      return Response.json({ email: "updated@example.com" });
    }
    return originalFetch(url, options);
  };

  try {
    const response = await fetch(`${baseUrl}/api/customer/email-change`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer valid-customer-token",
      },
      body: JSON.stringify({
        email: "updated@example.com",
        currentPassword: "valid-customer-password",
      }),
    });

    assert.equal(response.status, 200);
    assert.match((await response.json()).message, /Confirme o novo email/);
    assert.equal(authRequest.url, "https://supabase.example/auth/v1/user");
    assert.equal(authRequest.options.method, "PUT");
    assert.equal(authRequest.options.headers.apikey, "test-anon-key");
    assert.equal(authRequest.options.headers.Authorization, "Bearer valid-customer-token");
    assert.deepEqual(JSON.parse(authRequest.options.body), { email: "updated@example.com" });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalSupabaseUrl;
    if (originalAnonKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = originalAnonKey;
  }
});

test("customer profile, favorites and support messages are scoped to the signed-in customer", async () => {
  const headers = {
    "content-type": "application/json",
    authorization: "Bearer valid-customer-token",
  };
  const profileResponse = await fetch(`${baseUrl}/api/customer/profile`, { headers });
  assert.equal(profileResponse.status, 200);
  const initialProfile = await profileResponse.json();
  assert.equal(initialProfile.nome, "Cliente de teste");
  assert.equal(initialProfile.introducaoConcluida, false);

  const profileUpdateResponse = await fetch(`${baseUrl}/api/customer/profile`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({
      nome: "Cliente Atualizado",
      contacto: "+244900000001",
      currentPassword: "valid-customer-password",
    }),
  });
  assert.equal(profileUpdateResponse.status, 200);
  assert.equal((await profileUpdateResponse.json()).contacto, "+244900000001");

  const productUrl = `${baseUrl}/api/customer/favorites/${productId}`;
  const favoriteResponse = await fetch(productUrl, { method: "PUT", headers });
  assert.equal(favoriteResponse.status, 204);
  const favoritesResponse = await fetch(`${baseUrl}/api/customer/favorites`, { headers });
  assert.deepEqual(await favoritesResponse.json(), [productId]);

  const messageResponse = await fetch(`${baseUrl}/api/customer/messages`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      categoria: "duvida",
      assunto: "Estado da entrega",
      mensagem: "Gostaria de saber quando será entregue o meu pedido.",
    }),
  });
  assert.equal(messageResponse.status, 201);
  assert.equal((await messageResponse.json()).assunto, "Estado da entrega");
  const messagesResponse = await fetch(`${baseUrl}/api/customer/messages`, { headers });
  assert.equal((await messagesResponse.json()).length, 1);

  const onboardingResponse = await fetch(`${baseUrl}/api/customer/onboarding/complete`, {
    method: "POST",
    headers,
  });
  assert.deepEqual(await onboardingResponse.json(), { concluida: true });
  const updatedProfileResponse = await fetch(`${baseUrl}/api/customer/profile`, { headers });
  assert.equal((await updatedProfileResponse.json()).introducaoConcluida, true);

  const removeFavoriteResponse = await fetch(productUrl, { method: "DELETE", headers });
  assert.equal(removeFavoriteResponse.status, 204);
  const emptyFavoritesResponse = await fetch(`${baseUrl}/api/customer/favorites`, { headers });
  assert.deepEqual(await emptyFavoritesResponse.json(), []);
});

test("site settings require the current admin password before updating", async () => {
  const publicResponse = await fetch(`${baseUrl}/api/settings`);
  assert.equal(publicResponse.status, 200);
  assert.deepEqual(await publicResponse.json(), {
    siteName: "Bué de Alimentos",
    contactPhone: "+244 900 000 000",
    contactEmail: "mercado@email.com",
    location: "Luanda - Angola",
  });

  const settings = {
    siteName: "Mercado Exemplo",
    contactPhone: "+244 923 456 789",
    contactEmail: "contacto@exemplo.com",
    location: "Benguela - Angola",
  };
  const headers = {
    "content-type": "application/json",
    authorization: "Bearer valid-admin-token",
  };
  const unauthorizedResponse = await fetch(`${baseUrl}/api/admin/settings`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...settings, currentPassword: "valid-admin-password" }),
  });
  assert.equal(unauthorizedResponse.status, 401);

  const invalidPasswordResponse = await fetch(`${baseUrl}/api/admin/settings`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ ...settings, currentPassword: "incorrect-password" }),
  });
  assert.equal(invalidPasswordResponse.status, 401);
  assert.equal(siteSettings.site_name, "Bué de Alimentos");

  const invalidEmailResponse = await fetch(`${baseUrl}/api/admin/settings`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ ...settings, contactEmail: "email-invalido", currentPassword: "valid-admin-password" }),
  });
  assert.equal(invalidEmailResponse.status, 400);
  assert.equal(siteSettings.site_name, "Bué de Alimentos");

  const updateResponse = await fetch(`${baseUrl}/api/admin/settings`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ ...settings, currentPassword: "valid-admin-password" }),
  });
  assert.equal(updateResponse.status, 200);
  assert.deepEqual(await updateResponse.json(), settings);
  assert.equal(siteSettings.site_name, "Mercado Exemplo");
});

test("orders use database prices instead of client-submitted prices", async () => {
  const response = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer valid-customer-token",
    },
    body: JSON.stringify({
      cliente: "Cliente de teste",
      contacto: "+244900000000",
      morada: "Luanda",
      itens: [{ produto_id: productId, quantidade: 2 }],
    }),
  });

  assert.equal(response.status, 201);
  const order = await response.json();
  assert.equal(order.total, 5000);
  assert.equal(createdOrder.total, 5000);
  assert.equal(createdOrder.items[0].preco, 2500);
  assert.equal(createdOrder.customer_user_id, customerUser.id);
});

test("admins can block customers with a reason and blocked customers cannot shop", async () => {
  const adminHeaders = {
    "content-type": "application/json",
    authorization: "Bearer valid-admin-token",
  };
  const customerHeaders = {
    "content-type": "application/json",
    authorization: "Bearer valid-customer-token",
  };
  const customerList = await fetch(`${baseUrl}/api/admin/customers`, { headers: adminHeaders });
  assert.equal(customerList.status, 200);
  assert.equal((await customerList.json()).some((customer) => customer.id === customerUser.id), true);

  const blockResponse = await fetch(`${baseUrl}/api/admin/customers/${customerUser.id}/block`, {
    method: "PATCH",
    headers: adminHeaders,
    body: JSON.stringify({ motivo: "Pedidos anteriores ficaram por pagar." }),
  });
  assert.equal(blockResponse.status, 200);
  assert.equal((await blockResponse.json()).bloqueado, true);

  const profileResponse = await fetch(`${baseUrl}/api/customer/profile`, { headers: customerHeaders });
  const profile = await profileResponse.json();
  assert.equal(profile.bloqueado, true);
  assert.equal(profile.motivoBloqueio, "Pedidos anteriores ficaram por pagar.");

  const favoritesResponse = await fetch(`${baseUrl}/api/customer/favorites`, { headers: customerHeaders });
  assert.equal(favoritesResponse.status, 403);
  assert.equal((await favoritesResponse.json()).bloqueado, true);

  const profileUpdateResponse = await fetch(`${baseUrl}/api/customer/profile`, {
    method: "PATCH",
    headers: customerHeaders,
    body: JSON.stringify({
      nome: "Cliente Atualizado",
      contacto: "+244900000001",
      currentPassword: "valid-customer-password",
    }),
  });
  assert.equal(profileUpdateResponse.status, 403);

  const blockedOrderResponse = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: customerHeaders,
    body: JSON.stringify({
      cliente: "Cliente de teste",
      contacto: "+244900000000",
      morada: "Luanda",
      itens: [{ produto_id: productId, quantidade: 1 }],
    }),
  });
  assert.equal(blockedOrderResponse.status, 403);

  const blockedQuestion = await fetch(`${baseUrl}/api/customer/messages`, {
    method: "POST",
    headers: customerHeaders,
    body: JSON.stringify({ categoria: "duvida", assunto: "Pedido", mensagem: "Como resolvo esta situação?" }),
  });
  assert.equal(blockedQuestion.status, 201);
  const blockedComplaint = await fetch(`${baseUrl}/api/customer/messages`, {
    method: "POST",
    headers: customerHeaders,
    body: JSON.stringify({ categoria: "reclamacao", assunto: "Bloqueio", mensagem: "Solicito ajuda para resolver." }),
  });
  assert.equal(blockedComplaint.status, 201);
  const blockedOtherMessage = await fetch(`${baseUrl}/api/customer/messages`, {
    method: "POST",
    headers: customerHeaders,
    body: JSON.stringify({ categoria: "outro", assunto: "Outro assunto", mensagem: "Preciso de ajuda." }),
  });
  assert.equal(blockedOtherMessage.status, 403);

  const unblockResponse = await fetch(`${baseUrl}/api/admin/customers/${customerUser.id}/block`, {
    method: "DELETE",
    headers: adminHeaders,
  });
  assert.equal(unblockResponse.status, 204);
  const restoredProfile = await fetch(`${baseUrl}/api/customer/profile`, { headers: customerHeaders });
  assert.equal((await restoredProfile.json()).bloqueado, false);
});

test("visitors without a customer session cannot submit an order", async () => {
  const response = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      cliente: "Visitante",
      contacto: "+244900000000",
      morada: "Luanda",
      itens: [{ produto_id: productId, quantidade: 1 }],
    }),
  });
  assert.equal(response.status, 401);
});

test("public visitors can read active FAQs and admins can publish them", async () => {
  const initialResponse = await fetch(`${baseUrl}/api/faqs`);
  assert.equal(initialResponse.status, 200);
  assert.deepEqual(await initialResponse.json(), []);

  const payload = {
    pergunta: "Como faço um pedido?",
    resposta: "Adicione os produtos ao carrinho e envie o pedido.",
  };
  const unauthorizedResponse = await fetch(`${baseUrl}/api/admin/faqs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  assert.equal(unauthorizedResponse.status, 401);

  const createResponse = await fetch(`${baseUrl}/api/admin/faqs`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer valid-admin-token",
    },
    body: JSON.stringify(payload),
  });
  assert.equal(createResponse.status, 201);
  const createdFaq = await createResponse.json();
  assert.equal(createdFaq.pergunta, payload.pergunta);
  assert.equal(createdFaq.resposta, payload.resposta);

  const publicResponse = await fetch(`${baseUrl}/api/faqs`);
  assert.deepEqual(await publicResponse.json(), [createdFaq]);
});

test("public visitors can read a promotion until it is dismissed", async () => {
  const payload = {
    titulo: "Oferta da semana",
    resumo: "Descontos em produtos selecionados.",
    descricao: "Consulte o catálogo para ver os produtos abrangidos.",
  };
  const createResponse = await fetch(`${baseUrl}/api/admin/promotions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer valid-admin-token",
    },
    body: JSON.stringify(payload),
  });
  assert.equal(createResponse.status, 201);
  const createdPromotion = await createResponse.json();
  assert.equal(createdPromotion.dismissed, false);

  const publicResponse = await fetch(`${baseUrl}/api/promotions`);
  assert.deepEqual(await publicResponse.json(), createdPromotion);

  const dismissResponse = await fetch(`${baseUrl}/api/promotions/${createdPromotion.id}/dismiss`, {
    method: "PATCH",
  });
  assert.equal(dismissResponse.status, 200);
  assert.equal((await dismissResponse.json()).dismissed, true);

  const hiddenResponse = await fetch(`${baseUrl}/api/promotions`);
  assert.equal(await hiddenResponse.json(), null);
});
