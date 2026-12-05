# BarbeariaLux

Plataforma web de barbearia com interface em HTML/CSS/JavaScript, API Node.js/Express e persistência no Supabase. A autenticação usa Supabase Auth; os perfis, serviços, marcações, mensagens, notificações, FAQ e definições ficam no PostgreSQL do Supabase.

## Requisitos

- Node.js 20 ou superior
- Projeto Supabase

## Configuração

1. No Supabase, abre **SQL Editor**, executa o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) e confirma a criação das tabelas e dos dados iniciais.
2. Copia `.env.example` para `.env` e preenche `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` com os valores do projeto Supabase. A chave `service_role` é secreta: mantém-na apenas no servidor e nunca a coloques no frontend ou num repositório público.
3. Instala as dependências e inicia a aplicação:

   ```sh
   npm install
   npm start
   ```

4. Abre `http://localhost:3000`. Não abras `index.html` diretamente nem uses Live Server: a interface precisa da API Node.js no mesmo endereço.

## Criar o primeiro administrador

Define temporariamente `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `ADMIN_NAME` no `.env` e executa:

```sh
npm run create-admin
```

O comando cria a conta confirmada no Supabase Auth e atribui-lhe o papel `super_admin`. Remove as três variáveis do `.env` depois de criar a conta. Não existe palavra-passe de demonstração nem credencial de administrador no código.

## O que já está ligado ao backend

- Registo e login com Supabase Auth; palavras-passe nunca são guardadas na aplicação.
- Catálogo, FAQ e definições públicas carregados a partir do Supabase.
- Marcações com preços recalculados no servidor e numeração concorrente protegida por transação SQL.
- Lista de espera pública com nomes parcialmente ocultos.
- Perfil, histórico, mensagens e notificações associados à conta autenticada.
- Operações administrativas para marcações, catálogo, FAQ, clientes, mensagens, notificações, administradores e definições.
- A chave privilegiada do Supabase é usada apenas pelo servidor Node.js; a API verifica a sessão e o papel antes de cada operação protegida.

## Desenvolvimento

```sh
npm run dev
```

Os dados guardados pela versão antiga em `localStorage` não são importados. Essa versão guardava palavras-passe em texto simples; o navegador remove a cópia local antiga ao carregar esta versão.
