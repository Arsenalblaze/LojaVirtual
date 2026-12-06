# Bué de Alimentos

Loja online com catálogo, painel administrativo e autenticação de clientes integrados à API Node.js + Supabase. O painel gere produtos, categorias, perguntas frequentes, promoções, clientes, pedidos e mensagens de suporte. Administradores podem bloquear uma conta indicando o motivo; clientes bloqueados podem apenas consultar produtos e enviar dúvidas ou reclamações. Só clientes autenticados e não bloqueados podem enviar pedidos.

## Preparação

1. Crie um projeto Supabase e execute [`supabase/schema.sql`](./supabase/schema.sql) no SQL Editor.
2. Crie uma conta para o primeiro administrador em **Authentication → Users** e confirme o email.
3. No SQL Editor, atribua-lhe o papel de superadministrador (substitua o email). Este passo de provisionamento é necessário para criar outras contas administrativas:

   ```sql
   update auth.users
   set raw_app_meta_data =
     coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"superadmin"}'::jsonb
   where email = 'admin@exemplo.com';
   ```

4. Copie `.env.example` para `.env` e preencha as credenciais do projeto. A `SUPABASE_SERVICE_ROLE_KEY` é secreta e só deve existir no backend; nunca a coloque no HTML, JavaScript do browser ou repositório.
5. Na raiz do projeto, instale as dependências e inicie a API atualizada em `backend/server.js`:

   ```powershell
   npm install
   if (!(Test-Path .env)) { Copy-Item .env.example .env }
   npm run dev
   ```

   Preencha as credenciais do Supabase em `.env`. Por omissão, a API fica em `http://localhost:3000`; sirva `public/index.html` com Live Server (normalmente `http://localhost:5500`) e ajuste `CORS_ORIGIN` se usar outra origem. O modal de administrador autentica pela API e abre `admin.html` após o login.

## Publicar no GitHub e na Vercel

1. Envie o repositório ao GitHub sem incluir `.env`; o ficheiro está excluído pelo `.gitignore`.
2. Na Vercel, importe o repositório. A Vercel deteta o Express no `server.js` da raiz e publica os ficheiros estáticos de `public/`.
3. Configure `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` nas variáveis de ambiente do projeto Vercel. A chave `SERVICE_ROLE` deve permanecer apenas no backend.
4. Se usar um domínio personalizado, configure `CORS_ORIGIN` com a origem completa, por exemplo `https://loja.exemplo.com`. Os domínios Vercel do projeto são permitidos automaticamente.
5. Confirme que o schema de `supabase/schema.sql` foi executado no projeto Supabase e faça o deploy. A loja fica em `/`, e os painéis em `/admin.html` e `/customer.html`.

O campo de localização do produto é texto livre; a integração com Google Maps foi removida. O upload de imagens aceita ficheiros até 4 MB para caber nos limites das funções da Vercel.

## Endpoints

Os campos de produtos e categorias usam os nomes em português já presentes no site.

| Método | Caminho | Acesso | Descrição |
| --- | --- | --- | --- |
| GET | `/api/health` | Público | Verifica se a API está ativa |
| GET | `/api/products` | Público | Lista produtos ativos |
| GET | `/api/categories` | Público | Lista categorias |
| GET | `/api/faqs` | Público | Lista perguntas frequentes ativas |
| GET | `/api/promotions` | Público | Devolve a promoção ativa mais recente, se ainda não tiver sido fechada |
| GET | `/api/promotions/all` | Público | Lista todas as promoções ativas |
| GET | `/api/settings` | Público | Devolve o nome, os contactos e a localização da loja |
| POST | `/api/admin/login` | Público, limitado | Autentica o administrador com Supabase Auth |
| GET | `/api/admin/me` | Administrador | Devolve o papel da conta autenticada |
| GET | `/api/admin/customers` | Administrador | Lista as contas de clientes e o estado de bloqueio |
| PATCH | `/api/admin/customers/:id/block` | Administrador | Bloqueia um cliente e guarda o motivo apresentado na conta |
| DELETE | `/api/admin/customers/:id/block` | Administrador | Desbloqueia a conta do cliente |
| POST | `/api/admin/admins` | Superadministrador | Cria uma conta de administrador ou superadministrador |
| POST | `/api/customer/signup` | Público, limitado | Regista um cliente com Supabase Auth |
| POST | `/api/customer/login` | Público, limitado | Inicia sessão de cliente com Supabase Auth |
| POST | `/api/customer/messages` | Cliente autenticado | Envia uma dúvida ou reclamação |
| GET | `/api/customer/messages` | Cliente autenticado | Lista apenas as mensagens da própria conta, incluindo respostas |
| GET | `/api/admin/messages` | Administrador | Lista as mensagens da caixa de entrada da loja |
| PATCH | `/api/admin/messages/:id/reply` | Administrador | Responde a uma mensagem de cliente |
| POST | `/api/admin/password` | Administrador | Altera a palavra-passe após confirmar a atual |
| PUT | `/api/admin/settings` | Administrador | Atualiza os dados públicos da loja após confirmar a palavra-passe atual |
| POST | `/api/admin/products` | Administrador | Cria produto |
| PATCH | `/api/admin/products/:id` | Administrador | Atualiza produto |
| DELETE | `/api/admin/products/:id` | Administrador | Desativa produto sem apagar o histórico |
| POST | `/api/admin/faqs` | Administrador | Publica uma pergunta frequente |
| DELETE | `/api/admin/faqs/:id` | Administrador | Desativa uma pergunta frequente |
| GET | `/api/admin/promotions` | Administrador | Lista promoções e o estado de publicação |
| POST | `/api/admin/promotions` | Administrador | Publica uma promoção |
| DELETE | `/api/admin/promotions/:id` | Administrador | Desativa uma promoção |
| PATCH | `/api/promotions/:id/dismiss` | Público | Regista que a promoção foi fechada |
| POST | `/api/admin/categories` | Administrador | Cria categoria |
| DELETE | `/api/admin/categories/:id` | Administrador | Remove categoria |
| POST | `/api/orders` | Cliente autenticado, limitado | Cria pedido associado à conta e calcula o total com preços da base de dados |
| GET | `/api/admin/orders` | Administrador | Lista pedidos |
| PATCH | `/api/admin/orders/:id/status` | Administrador | Atualiza o estado do pedido |
| DELETE | `/api/admin/orders/:id` | Administrador | Remove pedido |
| GET | `/api/admin/reports/daily?date=AAAA-MM-DD` | Administrador | Resume pedidos e total do dia (UTC) |
| POST | `/api/admin/uploads` | Administrador | Envia imagem (`multipart/form-data`, campo `imagem`, até 4 MB) |

Para as rotas de administrador, envie `Authorization: Bearer <access_token>` com o token devolvido pelo endpoint de login.

O schema cria as tabelas `support_messages`, `promotions` e `site_settings`; execute [`supabase/schema.sql`](./supabase/schema.sql) no projeto Supabase para instalar ou atualizar estas áreas. As definições da loja incluem o nome do site, telefone, email e localização apresentados na página inicial. Guardar alterações exige a palavra-passe atual do administrador autenticado, validada pela API antes de atualizar a base de dados. Promoções novas começam com `dismissed = false`; confirmar o fecho grava `dismissed = true` na promoção e impede que ela volte a aparecer para os visitantes. A criação de contas na interface do painel só é mostrada a superadministradores, e a API também verifica o papel no servidor. Contas já existentes podem receber o papel `superadmin` pelo passo de provisionamento acima.

O schema também cria `customer_profiles` e `customer_favorites`, usadas pelo painel do cliente, e associa os novos pedidos à conta em `orders.customer_user_id`. Inclui os campos `is_blocked`, `block_reason`, `blocked_at` e `blocked_by` no perfil; a migração normaliza perfis antigos antes de instalar a constraint do estado de bloqueio e pode ser executada novamente. Execute-o no projeto Supabase antes de usar estas funções. A autenticação da conta fica persistida no navegador através do token de atualização; não reutilize o mesmo armazenamento num dispositivo partilhado e termine sessão quando necessário.

O acesso de cliente está disponível em `customer-auth.html` e o painel em `customer.html`. Clientes autenticados podem navegar no catálogo, gerir favoritos sincronizados com a conta, consultar promoções, notificações, FAQs e mensagens, enviar pedidos e atualizar o perfil. O carrinho de visitante é preservado durante o login e incorporado ao carrinho da conta. A apresentação inicial é guardada no perfil para aparecer apenas uma vez. A alteração do email pede a palavra-passe atual e usa o fluxo de verificação do Supabase Auth; a confirmação por email deve estar ativada nas definições de autenticação do projeto. Mensagens, favoritos e dados do perfil são associados à identidade autenticada pelo backend. O bloqueio é aplicado no servidor, não apenas na interface: impede pedidos, favoritos e alterações da conta, mas mantém a consulta do catálogo e o envio de dúvidas/reclamações.

| Método | Caminho | Acesso | Descrição |
| --- | --- | --- | --- |
| POST | `/api/customer/signup` | Público, limitado | Cria uma conta de cliente |
| POST | `/api/customer/login` | Público, limitado | Inicia sessão de cliente |
| POST | `/api/customer/refresh` | Público, limitado | Renova a sessão usando o token de atualização |
| GET | `/api/customer/profile` | Cliente autenticado | Obtém o perfil e o estado da apresentação inicial |
| POST | `/api/orders` | Cliente autenticado e não bloqueado | Envia o carrinho para pedido de entrega |
| PATCH | `/api/customer/profile` | Cliente autenticado | Atualiza nome e telefone após confirmar a palavra-passe |
| POST | `/api/customer/email-change` | Cliente autenticado | Solicita alteração do email com verificação |
| POST | `/api/customer/password` | Cliente autenticado | Altera a palavra-passe após confirmar a atual |
| GET | `/api/customer/favorites` | Cliente autenticado | Lista IDs de produtos favoritos |
| PUT | `/api/customer/favorites/:productId` | Cliente autenticado | Guarda um produto nos favoritos |
| DELETE | `/api/customer/favorites/:productId` | Cliente autenticado | Remove um produto dos favoritos |
| GET | `/api/customer/notifications` | Cliente autenticado | Lista respostas da loja e promoções |
| POST | `/api/customer/notifications/read` | Cliente autenticado | Regista a leitura das notificações |
| POST | `/api/customer/onboarding/complete` | Cliente autenticado | Guarda que a apresentação inicial foi concluída |
| GET | `/api/customer/messages` | Cliente autenticado | Lista as próprias mensagens e respostas |
| POST | `/api/customer/messages` | Cliente autenticado, limitado | Envia uma dúvida ou reclamação |

Exemplo de produto:

```json
{
  "nome": "Produto de exemplo",
  "preco": 2500,
  "categoria": "Bebidas",
  "imagem": "https://...",
  "descricao": "Descrição do produto",
  "localizacao": ""
}
```

Exemplo de pedido:

```json
{
  "cliente": "Nome do cliente",
  "contacto": "+244900000000",
  "morada": "Luanda",
  "itens": [
    { "produto_id": "UUID-DO-PRODUTO", "quantidade": 2 }
  ]
}
```

O preço total é calculado no servidor com os preços atuais dos produtos. As tabelas têm RLS ativa e não concedem acesso direto a utilizadores públicos; a API usa a chave de serviço exclusivamente no servidor.
