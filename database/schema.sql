-- =============================================================================
-- FIDESP — Sistema Completo de Controle de Receitas e Despesas
-- Fluxo de Caixa Individual e Compartilhado (100% Open Source & Local PostgreSQL)
-- Compatível com PostgreSQL 12+ (testado no banco local: pagamentos)
-- Idioma: Português do Brasil (pt-BR)
-- Recursos:
--   • Autenticação própria segura (bcrypt via pgcrypto + JWT na API)
--   • Row Level Security (RLS) real via role app_authenticated + app.current_user_id
--   • Separação nativa de ciclos de pagamento: DIA_01 e DIA_15
--   • Rateio (Split) com cálculo líquido "Quem deve a quem"
--   • Sincronização Offline-First (idempotência + Last-Write-Wins + Soft Delete)
--   • Realtime nativo via PostgreSQL LISTEN / NOTIFY -> WebSocket
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =============================================================================
-- 1. ROLE DE APLICAÇÃO PARA APLICAR RLS RIGOROSO (NOBYPASSRLS)
-- =============================================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_authenticated') THEN
        CREATE ROLE app_authenticated NOLOGIN NOBYPASSRLS;
    END IF;
END $$;

GRANT USAGE ON SCHEMA public TO app_authenticated;

-- =============================================================================
-- 2. TIPOS ENUMERADOS (ENUMS)
-- =============================================================================
DO $$ BEGIN
    CREATE TYPE public.workspace_type AS ENUM ('PESSOAL', 'COMPARTILHADO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.workspace_role AS ENUM ('ADMIN', 'MEMBRO', 'VISUALIZADOR');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.account_type AS ENUM (
        'DINHEIRO',
        'CONTA_CORRENTE',
        'POUPANCA',
        'CARTAO_CREDITO',
        'CARTEIRA_DIGITAL',
        'INVESTIMENTO'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.category_type AS ENUM ('RECEITA', 'DESPESA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.transaction_type AS ENUM ('RECEITA', 'DESPESA', 'TRANSFERENCIA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.transaction_status AS ENUM ('PAGO', 'PENDENTE', 'ATRASADO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.payment_method AS ENUM (
        'PIX',
        'CARTAO_CREDITO',
        'CARTAO_DEBITO',
        'BOLETO',
        'DINHEIRO',
        'TRANSFERENCIA',
        'OUTRO'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.recurrence_type AS ENUM ('UNICA', 'SEMANAL', 'MENSAL', 'ANUAL', 'PARCELADA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Separação nativa das despesas e receitas do Dia 01 e Dia 15
DO $$ BEGIN
    CREATE TYPE public.billing_cycle AS ENUM ('DIA_01', 'DIA_15');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE public.split_status AS ENUM ('PENDENTE', 'ACERTADO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- =============================================================================
-- 3. FUNÇÃO DE CONTEXTO DE SESSÃO (SUBSTITUI auth.uid() NO POSTGRESQL PURO)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
    SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid;
$$;

-- =============================================================================
-- 4. TABELAS PRINCIPAIS
-- =============================================================================

-- 4.1 Credenciais de autenticação local (100% open source, sem serviço externo)
CREATE TABLE IF NOT EXISTS public.auth_users (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email              text NOT NULL UNIQUE CHECK (char_length(trim(email)) > 3),
    password_hash      text NOT NULL,
    reset_token        text,
    reset_expires_at   timestamptz,
    created_at         timestamptz NOT NULL DEFAULT timezone('utc', now()),
    updated_at         timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- 4.2 Perfis públicos/internos
CREATE TABLE IF NOT EXISTS public.profiles (
    id          uuid PRIMARY KEY REFERENCES public.auth_users(id) ON DELETE CASCADE,
    nome        text NOT NULL CHECK (char_length(trim(nome)) > 0),
    email       text NOT NULL UNIQUE,
    avatar_url  text,
    created_at  timestamptz NOT NULL DEFAULT timezone('utc', now()),
    updated_at  timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- 4.3 Espaços de Trabalho (Pessoal ou Compartilhado)
CREATE TABLE IF NOT EXISTS public.workspaces (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nome        text NOT NULL CHECK (char_length(trim(nome)) > 0),
    tipo        public.workspace_type NOT NULL DEFAULT 'PESSOAL',
    owner_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    invite_code text UNIQUE DEFAULT upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    created_at  timestamptz NOT NULL DEFAULT timezone('utc', now()),
    updated_at  timestamptz NOT NULL DEFAULT timezone('utc', now()),
    deleted_at  timestamptz
);

-- 4.4 Membros (user_id NULL = participante sem conta / lançamento assistido)
CREATE TABLE IF NOT EXISTS public.workspace_members (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    user_id      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    display_name text NOT NULL CHECK (char_length(trim(display_name)) > 0),
    role         public.workspace_role NOT NULL DEFAULT 'MEMBRO',
    is_active    boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
    updated_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
    deleted_at   timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_members_user
    ON public.workspace_members (workspace_id, user_id)
    WHERE user_id IS NOT NULL AND deleted_at IS NULL;

-- 4.5 Contas / Carteiras
CREATE TABLE IF NOT EXISTS public.accounts (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id  uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    nome          text NOT NULL CHECK (char_length(trim(nome)) > 0),
    tipo          public.account_type NOT NULL DEFAULT 'CONTA_CORRENTE',
    saldo_inicial numeric(12,2) NOT NULL DEFAULT 0.00,
    cor           text NOT NULL DEFAULT '#10B981',
    icone         text NOT NULL DEFAULT 'wallet',
    created_at    timestamptz NOT NULL DEFAULT timezone('utc', now()),
    updated_at    timestamptz NOT NULL DEFAULT timezone('utc', now()),
    deleted_at    timestamptz
);

-- 4.6 Categorias e Subcategorias
CREATE TABLE IF NOT EXISTS public.categories (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    parent_id    uuid REFERENCES public.categories(id) ON DELETE SET NULL,
    nome         text NOT NULL CHECK (char_length(trim(nome)) > 0),
    tipo         public.category_type NOT NULL,
    cor          text NOT NULL DEFAULT '#6366F1',
    icone        text NOT NULL DEFAULT 'tag',
    created_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
    updated_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
    deleted_at   timestamptz
);

-- 4.7 Lançamentos (Receitas, Despesas e Transferências) com ciclo DIA_01 / DIA_15
CREATE TABLE IF NOT EXISTS public.transactions (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id           uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    account_id             uuid NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
    destination_account_id uuid REFERENCES public.accounts(id) ON DELETE RESTRICT,
    category_id            uuid REFERENCES public.categories(id) ON DELETE SET NULL,
    subcategory_id         uuid REFERENCES public.categories(id) ON DELETE SET NULL,
    paid_by_member_id      uuid NOT NULL REFERENCES public.workspace_members(id) ON DELETE RESTRICT,
    created_by_user_id     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    tipo                   public.transaction_type NOT NULL,
    descricao              text NOT NULL CHECK (char_length(trim(descricao)) > 0),
    valor                  numeric(12,2) NOT NULL CHECK (valor > 0),
    data_competencia       date NOT NULL,
    data_vencimento        date,
    data_pagamento         date,
    ciclo_pagamento        public.billing_cycle NOT NULL,
    status                 public.transaction_status NOT NULL DEFAULT 'PENDENTE',
    forma_pagamento        public.payment_method NOT NULL DEFAULT 'PIX',
    recorrencia            public.recurrence_type NOT NULL DEFAULT 'UNICA',
    recurrence_group_id    uuid,
    installment_index      integer CHECK (installment_index IS NULL OR installment_index >= 1),
    installment_total      integer CHECK (installment_total IS NULL OR installment_total >= 1),
    attachment_url         text,
    notes                  text,
    created_at             timestamptz NOT NULL DEFAULT timezone('utc', now()),
    updated_at             timestamptz NOT NULL DEFAULT timezone('utc', now()),
    deleted_at             timestamptz,

    CONSTRAINT chk_installment_range CHECK (
        installment_index IS NULL OR installment_total IS NULL OR installment_index <= installment_total
    ),
    CONSTRAINT chk_transfer_destination CHECK (
        tipo <> 'TRANSFERENCIA' OR (destination_account_id IS NOT NULL AND destination_account_id <> account_id)
    )
);

-- 4.8 Rateio / Divisão de Despesas
CREATE TABLE IF NOT EXISTS public.transaction_splits (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
    member_id      uuid NOT NULL REFERENCES public.workspace_members(id) ON DELETE RESTRICT,
    valor_parte    numeric(12,2) NOT NULL CHECK (valor_parte >= 0),
    percentual     numeric(5,2) CHECK (percentual IS NULL OR (percentual >= 0 AND percentual <= 100)),
    status_acerto  public.split_status NOT NULL DEFAULT 'PENDENTE',
    settled_at     timestamptz,
    created_at     timestamptz NOT NULL DEFAULT timezone('utc', now()),
    updated_at     timestamptz NOT NULL DEFAULT timezone('utc', now()),
    deleted_at     timestamptz,

    CONSTRAINT uq_transaction_split_member UNIQUE (transaction_id, member_id)
);

-- 4.9 Orçamentos / Metas (por categoria, pessoa e opcionalmente por ciclo Dia 01 / Dia 15)
CREATE TABLE IF NOT EXISTS public.budgets (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id    uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    category_id     uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
    member_id       uuid REFERENCES public.workspace_members(id) ON DELETE CASCADE,
    mes_referencia  date NOT NULL,
    ciclo_pagamento public.billing_cycle,
    valor_limite    numeric(12,2) NOT NULL CHECK (valor_limite > 0),
    created_at      timestamptz NOT NULL DEFAULT timezone('utc', now()),
    updated_at      timestamptz NOT NULL DEFAULT timezone('utc', now()),
    deleted_at      timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_budgets_scope_mensal
    ON public.budgets (
        workspace_id,
        category_id,
        COALESCE(member_id, '00000000-0000-0000-0000-000000000000'::uuid),
        mes_referencia
    )
    WHERE ciclo_pagamento IS NULL AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_budgets_scope_ciclo
    ON public.budgets (
        workspace_id,
        category_id,
        COALESCE(member_id, '00000000-0000-0000-0000-000000000000'::uuid),
        mes_referencia,
        ciclo_pagamento
    )
    WHERE ciclo_pagamento IS NOT NULL AND deleted_at IS NULL;

-- 4.10 Controle de Idempotência para Fila Offline (Web IndexedDB e Android Room)
CREATE TABLE IF NOT EXISTS public.sync_mutations (
    mutation_id  uuid PRIMARY KEY,
    user_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
    entity_type  text NOT NULL,
    entity_id    uuid,
    processed_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- =============================================================================
-- 5. ÍNDICES DE PERFORMANCE
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_workspaces_owner ON public.workspaces (owner_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_workspace_members_ws ON public.workspace_members (workspace_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON public.workspace_members (user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_accounts_ws ON public.accounts (workspace_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_categories_ws_tipo ON public.categories (workspace_id, tipo) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_categories_parent ON public.categories (parent_id) WHERE parent_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_ws_comp ON public.transactions (workspace_id, data_competencia DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_ws_ciclo ON public.transactions (workspace_id, data_competencia, ciclo_pagamento, tipo) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_ws_status ON public.transactions (workspace_id, status, data_vencimento) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_paid_by ON public.transactions (paid_by_member_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_category ON public.transactions (category_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_account ON public.transactions (account_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_recurrence ON public.transactions (recurrence_group_id) WHERE recurrence_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_ws_updated ON public.transactions (workspace_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_splits_tx ON public.transaction_splits (transaction_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_splits_member_status ON public.transaction_splits (member_id, status_acerto) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_budgets_ws_mes ON public.budgets (workspace_id, mes_referencia) WHERE deleted_at IS NULL;

-- =============================================================================
-- 6. FUNÇÕES AUXILIARES DE SEGURANÇA (SEM RECURSÃO RLS)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.is_workspace_member(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.workspace_members wm
        WHERE wm.workspace_id = p_workspace_id
          AND wm.user_id = public.current_user_id()
          AND wm.is_active = true
          AND wm.deleted_at IS NULL
    );
$$;

CREATE OR REPLACE FUNCTION public.get_workspace_role(p_workspace_id uuid)
RETURNS public.workspace_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT wm.role
    FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id
      AND wm.user_id = public.current_user_id()
      AND wm.is_active = true
      AND wm.deleted_at IS NULL
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_workspace_admin(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(public.get_workspace_role(p_workspace_id) = 'ADMIN'::public.workspace_role, false);
$$;

CREATE OR REPLACE FUNCTION public.can_write_workspace(p_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        public.get_workspace_role(p_workspace_id) IN ('ADMIN'::public.workspace_role, 'MEMBRO'::public.workspace_role),
        false
    );
$$;

CREATE OR REPLACE FUNCTION public.get_my_member_id(p_workspace_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT wm.id
    FROM public.workspace_members wm
    WHERE wm.workspace_id = p_workspace_id
      AND wm.user_id = public.current_user_id()
      AND wm.is_active = true
      AND wm.deleted_at IS NULL
    LIMIT 1;
$$;

-- =============================================================================
-- 7. FUNÇÕES DE TRIGGER, SEED PT-BR E REALTIME (PG_NOTIFY)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.fn_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := timezone('utc', now());
    RETURN NEW;
END;
$$;

-- Regras automáticas: vencimento, ciclo DIA_01 / DIA_15 e data_pagamento
CREATE OR REPLACE FUNCTION public.fn_resolve_transaction_defaults()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_dia integer;
BEGIN
    IF NEW.data_vencimento IS NULL THEN
        NEW.data_vencimento := NEW.data_competencia;
    END IF;

    -- Se o ciclo não foi explicitamente informado, classifica:
    -- Dias 01 a 14 => DIA_01 | Dias 15 a 31 => DIA_15
    IF NEW.ciclo_pagamento IS NULL THEN
        v_dia := EXTRACT(DAY FROM NEW.data_vencimento)::integer;
        IF v_dia < 15 THEN
            NEW.ciclo_pagamento := 'DIA_01'::public.billing_cycle;
        ELSE
            NEW.ciclo_pagamento := 'DIA_15'::public.billing_cycle;
        END IF;
    END IF;

    IF NEW.status = 'PAGO' AND NEW.data_pagamento IS NULL THEN
        NEW.data_pagamento := CURRENT_DATE;
    END IF;

    IF NEW.created_by_user_id IS NULL THEN
        NEW.created_by_user_id := public.current_user_id();
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_normalize_budget_month()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.mes_referencia := date_trunc('month', NEW.mes_referencia)::date;
    RETURN NEW;
END;
$$;

-- Seed automático de categorias (pt-BR) e contas iniciais em todo novo workspace
CREATE OR REPLACE FUNCTION public.fn_seed_default_workspace_data(p_workspace_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.accounts (workspace_id, nome, tipo, saldo_inicial, cor, icone)
    VALUES
        (p_workspace_id, 'Carteira (Dinheiro)', 'DINHEIRO',       0.00, '#10B981', 'banknote'),
        (p_workspace_id, 'Conta Principal',     'CONTA_CORRENTE', 0.00, '#2563EB', 'landmark'),
        (p_workspace_id, 'Cartão de Crédito',   'CARTAO_CREDITO', 0.00, '#8B5CF6', 'credit-card');

    -- Categorias de DESPESA em pt-BR
    INSERT INTO public.categories (workspace_id, nome, tipo, cor, icone)
    VALUES
        (p_workspace_id, 'Alimentação',      'DESPESA', '#F97316', 'utensils'),
        (p_workspace_id, 'Supermercado',     'DESPESA', '#EA580C', 'shopping-cart'),
        (p_workspace_id, 'Moradia',          'DESPESA', '#EF4444', 'home'),
        (p_workspace_id, 'Contas Fixas',     'DESPESA', '#DC2626', 'zap'),
        (p_workspace_id, 'Transporte',       'DESPESA', '#3B82F6', 'car'),
        (p_workspace_id, 'Saúde',            'DESPESA', '#14B8A6', 'heart-pulse'),
        (p_workspace_id, 'Educação',         'DESPESA', '#6366F1', 'graduation-cap'),
        (p_workspace_id, 'Lazer',            'DESPESA', '#EC4899', 'gamepad-2'),
        (p_workspace_id, 'Vestuário',        'DESPESA', '#A855F7', 'shirt'),
        (p_workspace_id, 'Assinaturas',      'DESPESA', '#0EA5E9', 'repeat'),
        (p_workspace_id, 'Pets',             'DESPESA', '#84CC16', 'paw-print'),
        (p_workspace_id, 'Outras Despesas',  'DESPESA', '#64748B', 'tag');

    -- Categorias de RECEITA em pt-BR
    INSERT INTO public.categories (workspace_id, nome, tipo, cor, icone)
    VALUES
        (p_workspace_id, 'Salário (Dia 01)',      'RECEITA', '#10B981', 'briefcase'),
        (p_workspace_id, 'Adiantamento (Dia 15)', 'RECEITA', '#059669', 'calendar-check'),
        (p_workspace_id, 'Freelance',             'RECEITA', '#22C55E', 'laptop'),
        (p_workspace_id, 'Investimentos',         'RECEITA', '#06B6D4', 'trending-up'),
        (p_workspace_id, 'Reembolso / Acerto',    'RECEITA', '#14B8A6', 'arrow-left-right'),
        (p_workspace_id, 'Outras Receitas',       'RECEITA', '#64748B', 'plus-circle');
END;
$$;

-- Ao criar workspace, vincula o criador como ADMIN e popula seed pt-BR
CREATE OR REPLACE FUNCTION public.fn_handle_new_workspace()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_owner_name text;
BEGIN
    SELECT nome INTO v_owner_name FROM public.profiles WHERE id = NEW.owner_id;

    INSERT INTO public.workspace_members (workspace_id, user_id, display_name, role)
    VALUES (NEW.id, NEW.owner_id, COALESCE(v_owner_name, 'Administrador'), 'ADMIN');

    PERFORM public.fn_seed_default_workspace_data(NEW.id);
    RETURN NEW;
END;
$$;

-- Notificação Realtime via PostgreSQL LISTEN/NOTIFY para WebSockets
CREATE OR REPLACE FUNCTION public.fn_notify_realtime()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_workspace_id uuid;
    v_id           uuid;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_id := OLD.id;
        IF TG_TABLE_NAME = 'transaction_splits' THEN
            SELECT workspace_id INTO v_workspace_id FROM public.transactions WHERE id = OLD.transaction_id;
        ELSIF TG_TABLE_NAME = 'workspaces' THEN
            v_workspace_id := OLD.id;
        ELSE
            v_workspace_id := OLD.workspace_id;
        END IF;
    ELSE
        v_id := NEW.id;
        IF TG_TABLE_NAME = 'transaction_splits' THEN
            SELECT workspace_id INTO v_workspace_id FROM public.transactions WHERE id = NEW.transaction_id;
        ELSIF TG_TABLE_NAME = 'workspaces' THEN
            v_workspace_id := NEW.id;
        ELSE
            v_workspace_id := NEW.workspace_id;
        END IF;
    END IF;

    PERFORM pg_notify(
        'fidesp_events',
        json_build_object(
            'table', TG_TABLE_NAME,
            'op', TG_OP,
            'id', v_id,
            'workspace_id', v_workspace_id,
            'ts', timezone('utc', now())
        )::text
    );
    RETURN COALESCE(NEW, OLD);
END;
$$;

-- =============================================================================
-- 8. REGISTRO DOS TRIGGERS
-- =============================================================================
DROP TRIGGER IF EXISTS trg_auth_users_updated_at ON public.auth_users;
CREATE TRIGGER trg_auth_users_updated_at BEFORE UPDATE ON public.auth_users
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_workspaces_updated_at ON public.workspaces;
CREATE TRIGGER trg_workspaces_updated_at BEFORE UPDATE ON public.workspaces
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_workspace_members_updated_at ON public.workspace_members;
CREATE TRIGGER trg_workspace_members_updated_at BEFORE UPDATE ON public.workspace_members
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_accounts_updated_at ON public.accounts;
CREATE TRIGGER trg_accounts_updated_at BEFORE UPDATE ON public.accounts
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at BEFORE UPDATE ON public.categories
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_transactions_defaults ON public.transactions;
CREATE TRIGGER trg_transactions_defaults BEFORE INSERT OR UPDATE ON public.transactions
    FOR EACH ROW EXECUTE FUNCTION public.fn_resolve_transaction_defaults();

DROP TRIGGER IF EXISTS trg_transactions_updated_at ON public.transactions;
CREATE TRIGGER trg_transactions_updated_at BEFORE UPDATE ON public.transactions
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_splits_updated_at ON public.transaction_splits;
CREATE TRIGGER trg_splits_updated_at BEFORE UPDATE ON public.transaction_splits
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_budgets_normalize ON public.budgets;
CREATE TRIGGER trg_budgets_normalize BEFORE INSERT OR UPDATE ON public.budgets
    FOR EACH ROW EXECUTE FUNCTION public.fn_normalize_budget_month();

DROP TRIGGER IF EXISTS trg_budgets_updated_at ON public.budgets;
CREATE TRIGGER trg_budgets_updated_at BEFORE UPDATE ON public.budgets
    FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

DROP TRIGGER IF EXISTS trg_after_workspace_insert ON public.workspaces;
CREATE TRIGGER trg_after_workspace_insert AFTER INSERT ON public.workspaces
    FOR EACH ROW EXECUTE FUNCTION public.fn_handle_new_workspace();

-- Triggers Realtime
DROP TRIGGER IF EXISTS trg_rt_transactions ON public.transactions;
CREATE TRIGGER trg_rt_transactions AFTER INSERT OR UPDATE OR DELETE ON public.transactions
    FOR EACH ROW EXECUTE FUNCTION public.fn_notify_realtime();

DROP TRIGGER IF EXISTS trg_rt_splits ON public.transaction_splits;
CREATE TRIGGER trg_rt_splits AFTER INSERT OR UPDATE OR DELETE ON public.transaction_splits
    FOR EACH ROW EXECUTE FUNCTION public.fn_notify_realtime();

DROP TRIGGER IF EXISTS trg_rt_accounts ON public.accounts;
CREATE TRIGGER trg_rt_accounts AFTER INSERT OR UPDATE OR DELETE ON public.accounts
    FOR EACH ROW EXECUTE FUNCTION public.fn_notify_realtime();

DROP TRIGGER IF EXISTS trg_rt_categories ON public.categories;
CREATE TRIGGER trg_rt_categories AFTER INSERT OR UPDATE OR DELETE ON public.categories
    FOR EACH ROW EXECUTE FUNCTION public.fn_notify_realtime();

DROP TRIGGER IF EXISTS trg_rt_budgets ON public.budgets;
CREATE TRIGGER trg_rt_budgets AFTER INSERT OR UPDATE OR DELETE ON public.budgets
    FOR EACH ROW EXECUTE FUNCTION public.fn_notify_realtime();

DROP TRIGGER IF EXISTS trg_rt_members ON public.workspace_members;
CREATE TRIGGER trg_rt_members AFTER INSERT OR UPDATE OR DELETE ON public.workspace_members
    FOR EACH ROW EXECUTE FUNCTION public.fn_notify_realtime();

-- =============================================================================
-- 9. FUNÇÕES DE NEGÓCIO (CONVITES, CICLOS DIA 01/15, PARCELAS, RATEIO E SYNC LWW)
-- =============================================================================

-- 9.1 Entrar em espaço compartilhado por código de convite
CREATE OR REPLACE FUNCTION public.fn_join_workspace_by_invite(
    p_invite_code  text,
    p_display_name text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid          uuid := public.current_user_id();
    v_workspace_id uuid;
    v_user_name    text;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Usuário não autenticado.';
    END IF;

    SELECT id INTO v_workspace_id
    FROM public.workspaces
    WHERE upper(invite_code) = upper(trim(p_invite_code))
      AND tipo = 'COMPARTILHADO'
      AND deleted_at IS NULL
    LIMIT 1;

    IF v_workspace_id IS NULL THEN
        RAISE EXCEPTION 'Código de convite inválido ou espaço não encontrado.';
    END IF;

    SELECT nome INTO v_user_name FROM public.profiles WHERE id = v_uid;

    INSERT INTO public.workspace_members (workspace_id, user_id, display_name, role)
    VALUES (
        v_workspace_id,
        v_uid,
        COALESCE(NULLIF(trim(p_display_name), ''), v_user_name, 'Membro'),
        'MEMBRO'
    )
    ON CONFLICT (workspace_id, user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL
    DO UPDATE SET is_active = true, updated_at = timezone('utc', now());

    RETURN v_workspace_id;
END;
$$;

-- 9.2 Resumo mensal separado por Ciclo DIA_01 e Ciclo DIA_15
CREATE OR REPLACE FUNCTION public.fn_get_cycle_summary(
    p_workspace_id   uuid,
    p_mes_referencia date
)
RETURNS TABLE (
    ciclo              public.billing_cycle,
    receitas_pagas     numeric(12,2),
    receitas_pendentes numeric(12,2),
    despesas_pagas     numeric(12,2),
    despesas_pendentes numeric(12,2),
    despesas_atrasadas numeric(12,2),
    saldo_realizado    numeric(12,2),
    saldo_previsto     numeric(12,2),
    qtd_lancamentos    bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    WITH ciclos AS (
        SELECT unnest(ARRAY['DIA_01'::public.billing_cycle, 'DIA_15'::public.billing_cycle]) AS ciclo
    ),
    tx AS (
        SELECT
            t.*,
            CASE
                WHEN t.status = 'PENDENTE' AND COALESCE(t.data_vencimento, t.data_competencia) < CURRENT_DATE
                    THEN 'ATRASADO'::public.transaction_status
                ELSE t.status
            END AS status_efetivo
        FROM public.transactions t
        WHERE t.workspace_id = p_workspace_id
          AND t.deleted_at IS NULL
          AND date_trunc('month', t.data_competencia)::date = date_trunc('month', p_mes_referencia)::date
    )
    SELECT
        c.ciclo,
        COALESCE(SUM(CASE WHEN tx.tipo = 'RECEITA' AND tx.status_efetivo = 'PAGO' THEN tx.valor ELSE 0 END), 0)::numeric(12,2) AS receitas_pagas,
        COALESCE(SUM(CASE WHEN tx.tipo = 'RECEITA' AND tx.status_efetivo IN ('PENDENTE', 'ATRASADO') THEN tx.valor ELSE 0 END), 0)::numeric(12,2) AS receitas_pendentes,
        COALESCE(SUM(CASE WHEN tx.tipo = 'DESPESA' AND tx.status_efetivo = 'PAGO' THEN tx.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_pagas,
        COALESCE(SUM(CASE WHEN tx.tipo = 'DESPESA' AND tx.status_efetivo = 'PENDENTE' THEN tx.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_pendentes,
        COALESCE(SUM(CASE WHEN tx.tipo = 'DESPESA' AND tx.status_efetivo = 'ATRASADO' THEN tx.valor ELSE 0 END), 0)::numeric(12,2) AS despesas_atrasadas,
        (
            COALESCE(SUM(CASE WHEN tx.tipo = 'RECEITA' AND tx.status_efetivo = 'PAGO' THEN tx.valor ELSE 0 END), 0) -
            COALESCE(SUM(CASE WHEN tx.tipo = 'DESPESA' AND tx.status_efetivo = 'PAGO' THEN tx.valor ELSE 0 END), 0)
        )::numeric(12,2) AS saldo_realizado,
        (
            COALESCE(SUM(CASE WHEN tx.tipo = 'RECEITA' THEN tx.valor ELSE 0 END), 0) -
            COALESCE(SUM(CASE WHEN tx.tipo = 'DESPESA' THEN tx.valor ELSE 0 END), 0)
        )::numeric(12,2) AS saldo_previsto,
        COUNT(tx.id) AS qtd_lancamentos
    FROM ciclos c
    LEFT JOIN tx ON tx.ciclo_pagamento = c.ciclo
    GROUP BY c.ciclo
    ORDER BY c.ciclo;
$$;

-- 9.3 Cálculo líquido de "Quem deve a quem" (com filtro opcional por mês e ciclo DIA_01/DIA_15)
CREATE OR REPLACE FUNCTION public.fn_get_who_owes_whom(
    p_workspace_id   uuid,
    p_mes_referencia date DEFAULT NULL,
    p_ciclo          public.billing_cycle DEFAULT NULL
)
RETURNS TABLE (
    devedor_id    uuid,
    devedor_nome  text,
    credor_id     uuid,
    credor_nome   text,
    valor_liquido numeric(12,2)
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    WITH raw_debts AS (
        SELECT
            ts.member_id         AS devedor_id,
            t.paid_by_member_id  AS credor_id,
            SUM(ts.valor_parte)  AS valor
        FROM public.transaction_splits ts
        INNER JOIN public.transactions t ON t.id = ts.transaction_id
        WHERE t.workspace_id = p_workspace_id
          AND t.deleted_at IS NULL
          AND ts.deleted_at IS NULL
          AND t.tipo = 'DESPESA'
          AND ts.status_acerto = 'PENDENTE'
          AND ts.member_id <> t.paid_by_member_id
          AND (p_mes_referencia IS NULL OR date_trunc('month', t.data_competencia)::date = date_trunc('month', p_mes_referencia)::date)
          AND (p_ciclo IS NULL OR t.ciclo_pagamento = p_ciclo)
        GROUP BY ts.member_id, t.paid_by_member_id
    ),
    paired AS (
        SELECT
            LEAST(devedor_id, credor_id)    AS m1,
            GREATEST(devedor_id, credor_id) AS m2,
            SUM(CASE WHEN devedor_id < credor_id THEN valor ELSE -valor END) AS saldo_m1_deve_m2
        FROM raw_debts
        GROUP BY LEAST(devedor_id, credor_id), GREATEST(devedor_id, credor_id)
    ),
    netted AS (
        SELECT
            CASE WHEN saldo_m1_deve_m2 > 0 THEN m1 ELSE m2 END AS devedor_id,
            CASE WHEN saldo_m1_deve_m2 > 0 THEN m2 ELSE m1 END AS credor_id,
            ABS(saldo_m1_deve_m2)::numeric(12,2)               AS valor_liquido
        FROM paired
        WHERE ABS(saldo_m1_deve_m2) >= 0.01
    )
    SELECT
        n.devedor_id,
        dm.display_name AS devedor_nome,
        n.credor_id,
        cm.display_name AS credor_nome,
        n.valor_liquido
    FROM netted n
    INNER JOIN public.workspace_members dm ON dm.id = n.devedor_id
    INNER JOIN public.workspace_members cm ON cm.id = n.credor_id
    ORDER BY n.valor_liquido DESC;
$$;

-- 9.4 Registrar acerto / reembolso entre membros
CREATE OR REPLACE FUNCTION public.fn_settle_member_debts(
    p_workspace_id   uuid,
    p_devedor_id     uuid,
    p_credor_id      uuid,
    p_mes_referencia date DEFAULT NULL,
    p_ciclo          public.billing_cycle DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_updated      integer;
    v_my_member_id uuid;
BEGIN
    v_my_member_id := public.get_my_member_id(p_workspace_id);

    IF NOT (
        public.is_workspace_admin(p_workspace_id)
        OR (
            public.can_write_workspace(p_workspace_id)
            AND v_my_member_id IN (p_devedor_id, p_credor_id)
        )
    ) THEN
        RAISE EXCEPTION 'Permissão insuficiente para registrar acerto entre estes membros.';
    END IF;

    UPDATE public.transaction_splits ts
    SET
        status_acerto = 'ACERTADO',
        settled_at    = timezone('utc', now()),
        updated_at    = timezone('utc', now())
    FROM public.transactions t
    WHERE ts.transaction_id = t.id
      AND t.workspace_id = p_workspace_id
      AND t.deleted_at IS NULL
      AND ts.deleted_at IS NULL
      AND ts.status_acerto = 'PENDENTE'
      AND (
          (ts.member_id = p_devedor_id AND t.paid_by_member_id = p_credor_id)
          OR
          (ts.member_id = p_credor_id AND t.paid_by_member_id = p_devedor_id)
      )
      AND (p_mes_referencia IS NULL OR date_trunc('month', t.data_competencia)::date = date_trunc('month', p_mes_referencia)::date)
      AND (p_ciclo IS NULL OR t.ciclo_pagamento = p_ciclo);

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN v_updated;
END;
$$;

-- 9.5 Gerar automaticamente parcelas futuras mantendo o ciclo DIA_01 ou DIA_15
CREATE OR REPLACE FUNCTION public.fn_create_installment_transactions(
    p_workspace_id      uuid,
    p_account_id        uuid,
    p_category_id       uuid,
    p_paid_by_member_id uuid,
    p_tipo              public.transaction_type,
    p_descricao         text,
    p_valor_total       numeric(12,2),
    p_primeira_data     date,
    p_ciclo_pagamento   public.billing_cycle,
    p_total_parcelas    integer,
    p_forma_pagamento   public.payment_method DEFAULT 'CARTAO_CREDITO',
    p_notes             text DEFAULT NULL
)
RETURNS SETOF public.transactions
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_group_id       uuid := gen_random_uuid();
    v_valor_base     numeric(12,2);
    v_centavos_resto numeric(12,2);
    v_valor_parcela  numeric(12,2);
    v_data_parcela   date;
    i                integer;
BEGIN
    IF p_total_parcelas < 2 OR p_total_parcelas > 120 THEN
        RAISE EXCEPTION 'O número de parcelas deve estar entre 2 e 120.';
    END IF;

    IF NOT public.can_write_workspace(p_workspace_id) THEN
        RAISE EXCEPTION 'Permissão insuficiente para criar lançamentos neste espaço.';
    END IF;

    v_valor_base := trunc(p_valor_total / p_total_parcelas, 2);
    v_centavos_resto := p_valor_total - (v_valor_base * p_total_parcelas);

    FOR i IN 1..p_total_parcelas LOOP
        v_data_parcela := (p_primeira_data + ((i - 1) || ' months')::interval)::date;
        v_valor_parcela := CASE WHEN i = 1 THEN v_valor_base + v_centavos_resto ELSE v_valor_base END;

        RETURN QUERY
        INSERT INTO public.transactions (
            workspace_id, account_id, category_id, paid_by_member_id, created_by_user_id,
            tipo, descricao, valor, data_competencia, data_vencimento, ciclo_pagamento,
            status, forma_pagamento, recorrencia, recurrence_group_id,
            installment_index, installment_total, notes
        ) VALUES (
            p_workspace_id, p_account_id, p_category_id, p_paid_by_member_id, public.current_user_id(),
            p_tipo, format('%s (%s/%s)', trim(p_descricao), i, p_total_parcelas),
            v_valor_parcela, v_data_parcela, v_data_parcela, p_ciclo_pagamento,
            'PENDENTE', p_forma_pagamento, 'PARCELADA', v_group_id, i, p_total_parcelas, p_notes
        )
        RETURNING *;
    END LOOP;
END;
$$;

-- 9.6 Upsert Offline-First com Last-Write-Wins (LWW baseado em updated_at UTC)
CREATE OR REPLACE FUNCTION public.fn_sync_upsert_transaction(
    p_id                     uuid,
    p_workspace_id           uuid,
    p_account_id             uuid,
    p_destination_account_id uuid,
    p_category_id            uuid,
    p_subcategory_id         uuid,
    p_paid_by_member_id      uuid,
    p_tipo                   public.transaction_type,
    p_descricao              text,
    p_valor                  numeric(12,2),
    p_data_competencia       date,
    p_data_vencimento        date,
    p_data_pagamento         date,
    p_ciclo_pagamento        public.billing_cycle,
    p_status                 public.transaction_status,
    p_forma_pagamento        public.payment_method,
    p_recorrencia            public.recurrence_type,
    p_recurrence_group_id    uuid,
    p_installment_index      integer,
    p_installment_total      integer,
    p_attachment_url         text,
    p_notes                  text,
    p_client_updated_at      timestamptz,
    p_deleted_at             timestamptz DEFAULT NULL
)
RETURNS public.transactions
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_existing public.transactions;
    v_result   public.transactions;
BEGIN
    SELECT * INTO v_existing FROM public.transactions WHERE id = p_id;

    -- Resolução de conflito LWW: preserva versão do servidor se for mais recente
    IF FOUND AND v_existing.updated_at > p_client_updated_at THEN
        RETURN v_existing;
    END IF;

    INSERT INTO public.transactions (
        id, workspace_id, account_id, destination_account_id, category_id, subcategory_id,
        paid_by_member_id, created_by_user_id, tipo, descricao, valor,
        data_competencia, data_vencimento, data_pagamento, ciclo_pagamento,
        status, forma_pagamento, recorrencia, recurrence_group_id,
        installment_index, installment_total, attachment_url, notes,
        updated_at, deleted_at
    ) VALUES (
        p_id, p_workspace_id, p_account_id, p_destination_account_id, p_category_id, p_subcategory_id,
        p_paid_by_member_id, public.current_user_id(), p_tipo, p_descricao, p_valor,
        p_data_competencia, p_data_vencimento, p_data_pagamento, p_ciclo_pagamento,
        p_status, p_forma_pagamento, p_recorrencia, p_recurrence_group_id,
        p_installment_index, p_installment_total, p_attachment_url, p_notes,
        GREATEST(p_client_updated_at, timezone('utc', now())), p_deleted_at
    )
    ON CONFLICT (id) DO UPDATE SET
        account_id             = EXCLUDED.account_id,
        destination_account_id = EXCLUDED.destination_account_id,
        category_id            = EXCLUDED.category_id,
        subcategory_id         = EXCLUDED.subcategory_id,
        paid_by_member_id      = EXCLUDED.paid_by_member_id,
        tipo                   = EXCLUDED.tipo,
        descricao              = EXCLUDED.descricao,
        valor                  = EXCLUDED.valor,
        data_competencia       = EXCLUDED.data_competencia,
        data_vencimento        = EXCLUDED.data_vencimento,
        data_pagamento         = EXCLUDED.data_pagamento,
        ciclo_pagamento        = EXCLUDED.ciclo_pagamento,
        status                 = EXCLUDED.status,
        forma_pagamento        = EXCLUDED.forma_pagamento,
        recorrencia            = EXCLUDED.recorrencia,
        recurrence_group_id    = EXCLUDED.recurrence_group_id,
        installment_index      = EXCLUDED.installment_index,
        installment_total      = EXCLUDED.installment_total,
        attachment_url         = EXCLUDED.attachment_url,
        notes                  = EXCLUDED.notes,
        deleted_at             = EXCLUDED.deleted_at,
        updated_at             = timezone('utc', now())
    RETURNING * INTO v_result;

    RETURN v_result;
END;
$$;

-- =============================================================================
-- 10. ROW LEVEL SECURITY (RLS) E PERMISSÕES RBAC
-- =============================================================================
ALTER TABLE public.profiles           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_splits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_mutations     ENABLE ROW LEVEL SECURITY;

-- PROFILES
DROP POLICY IF EXISTS "profiles_select_own_or_coworker" ON public.profiles;
CREATE POLICY "profiles_select_own_or_coworker" ON public.profiles FOR SELECT
USING (
    id = public.current_user_id()
    OR EXISTS (
        SELECT 1
        FROM public.workspace_members wm_self
        INNER JOIN public.workspace_members wm_other ON wm_self.workspace_id = wm_other.workspace_id
        WHERE wm_self.user_id = public.current_user_id()
          AND wm_other.user_id = profiles.id
          AND wm_self.deleted_at IS NULL
          AND wm_other.deleted_at IS NULL
    )
);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE
USING (id = public.current_user_id())
WITH CHECK (id = public.current_user_id());

-- WORKSPACES
DROP POLICY IF EXISTS "workspaces_select_member" ON public.workspaces;
CREATE POLICY "workspaces_select_member" ON public.workspaces FOR SELECT
USING (public.is_workspace_member(id));

DROP POLICY IF EXISTS "workspaces_insert_authenticated" ON public.workspaces;
CREATE POLICY "workspaces_insert_authenticated" ON public.workspaces FOR INSERT
WITH CHECK (public.current_user_id() IS NOT NULL AND owner_id = public.current_user_id());

DROP POLICY IF EXISTS "workspaces_update_admin" ON public.workspaces;
CREATE POLICY "workspaces_update_admin" ON public.workspaces FOR UPDATE
USING (public.is_workspace_admin(id))
WITH CHECK (public.is_workspace_admin(id));

DROP POLICY IF EXISTS "workspaces_delete_admin" ON public.workspaces;
CREATE POLICY "workspaces_delete_admin" ON public.workspaces FOR DELETE
USING (public.is_workspace_admin(id));

-- WORKSPACE_MEMBERS
DROP POLICY IF EXISTS "members_select_same_workspace" ON public.workspace_members;
CREATE POLICY "members_select_same_workspace" ON public.workspace_members FOR SELECT
USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "members_insert_admin" ON public.workspace_members;
CREATE POLICY "members_insert_admin" ON public.workspace_members FOR INSERT
WITH CHECK (public.is_workspace_admin(workspace_id));

DROP POLICY IF EXISTS "members_update_admin" ON public.workspace_members;
CREATE POLICY "members_update_admin" ON public.workspace_members FOR UPDATE
USING (public.is_workspace_admin(workspace_id))
WITH CHECK (public.is_workspace_admin(workspace_id));

DROP POLICY IF EXISTS "members_delete_admin" ON public.workspace_members;
CREATE POLICY "members_delete_admin" ON public.workspace_members FOR DELETE
USING (public.is_workspace_admin(workspace_id));

-- ACCOUNTS
DROP POLICY IF EXISTS "accounts_select_member" ON public.accounts;
CREATE POLICY "accounts_select_member" ON public.accounts FOR SELECT
USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "accounts_write_admin" ON public.accounts;
CREATE POLICY "accounts_write_admin" ON public.accounts FOR ALL
USING (public.is_workspace_admin(workspace_id))
WITH CHECK (public.is_workspace_admin(workspace_id));

-- CATEGORIES
DROP POLICY IF EXISTS "categories_select_member" ON public.categories;
CREATE POLICY "categories_select_member" ON public.categories FOR SELECT
USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "categories_write_admin" ON public.categories;
CREATE POLICY "categories_write_admin" ON public.categories FOR ALL
USING (public.is_workspace_admin(workspace_id))
WITH CHECK (public.is_workspace_admin(workspace_id));

-- TRANSACTIONS
DROP POLICY IF EXISTS "transactions_select_member" ON public.transactions;
CREATE POLICY "transactions_select_member" ON public.transactions FOR SELECT
USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "transactions_insert_writer" ON public.transactions;
CREATE POLICY "transactions_insert_writer" ON public.transactions FOR INSERT
WITH CHECK (
    public.can_write_workspace(workspace_id)
    AND (
        public.is_workspace_admin(workspace_id)
        OR created_by_user_id IS NULL
        OR created_by_user_id = public.current_user_id()
    )
);

DROP POLICY IF EXISTS "transactions_update_admin_or_owner" ON public.transactions;
CREATE POLICY "transactions_update_admin_or_owner" ON public.transactions FOR UPDATE
USING (
    public.is_workspace_admin(workspace_id)
    OR (
        public.get_workspace_role(workspace_id) = 'MEMBRO'::public.workspace_role
        AND (
            created_by_user_id = public.current_user_id()
            OR paid_by_member_id = public.get_my_member_id(workspace_id)
        )
    )
)
WITH CHECK (
    public.is_workspace_admin(workspace_id)
    OR (
        public.get_workspace_role(workspace_id) = 'MEMBRO'::public.workspace_role
        AND (
            created_by_user_id = public.current_user_id()
            OR paid_by_member_id = public.get_my_member_id(workspace_id)
        )
    )
);

DROP POLICY IF EXISTS "transactions_delete_admin" ON public.transactions;
CREATE POLICY "transactions_delete_admin" ON public.transactions FOR DELETE
USING (public.is_workspace_admin(workspace_id));

-- TRANSACTION_SPLITS
DROP POLICY IF EXISTS "splits_select_member" ON public.transaction_splits;
CREATE POLICY "splits_select_member" ON public.transaction_splits FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM public.transactions t
        WHERE t.id = transaction_splits.transaction_id
          AND public.is_workspace_member(t.workspace_id)
    )
);

DROP POLICY IF EXISTS "splits_write_admin_or_tx_owner" ON public.transaction_splits;
CREATE POLICY "splits_write_admin_or_tx_owner" ON public.transaction_splits FOR ALL
USING (
    EXISTS (
        SELECT 1 FROM public.transactions t
        WHERE t.id = transaction_splits.transaction_id
          AND (
              public.is_workspace_admin(t.workspace_id)
              OR (
                  public.get_workspace_role(t.workspace_id) = 'MEMBRO'::public.workspace_role
                  AND (
                      t.created_by_user_id = public.current_user_id()
                      OR t.paid_by_member_id = public.get_my_member_id(t.workspace_id)
                  )
              )
          )
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1 FROM public.transactions t
        WHERE t.id = transaction_splits.transaction_id
          AND (
              public.is_workspace_admin(t.workspace_id)
              OR (
                  public.get_workspace_role(t.workspace_id) = 'MEMBRO'::public.workspace_role
                  AND (
                      t.created_by_user_id = public.current_user_id()
                      OR t.paid_by_member_id = public.get_my_member_id(t.workspace_id)
                  )
              )
          )
    )
);

-- BUDGETS
DROP POLICY IF EXISTS "budgets_select_member" ON public.budgets;
CREATE POLICY "budgets_select_member" ON public.budgets FOR SELECT
USING (public.is_workspace_member(workspace_id));

DROP POLICY IF EXISTS "budgets_write_admin" ON public.budgets;
CREATE POLICY "budgets_write_admin" ON public.budgets FOR ALL
USING (public.is_workspace_admin(workspace_id))
WITH CHECK (public.is_workspace_admin(workspace_id));

-- SYNC_MUTATIONS
DROP POLICY IF EXISTS "sync_mutations_own" ON public.sync_mutations;
CREATE POLICY "sync_mutations_own" ON public.sync_mutations FOR ALL
USING (user_id = public.current_user_id())
WITH CHECK (user_id = public.current_user_id());

-- =============================================================================
-- 11. CONCESSÃO DE PRIVILÉGIOS PARA A ROLE app_authenticated
-- =============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.profiles,
    public.workspaces,
    public.workspace_members,
    public.accounts,
    public.categories,
    public.transactions,
    public.transaction_splits,
    public.budgets,
    public.sync_mutations
TO app_authenticated;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO app_authenticated;
