-- PostgreSQL calculation schema and public unit dictionaries. Session tables start empty.
SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

CREATE FUNCTION public.fn_calc_amount_of_delay(p_dt_work_days integer, p_dt_total_days integer, p_unit_code text, p_value numeric, p_balance numeric) RETURNS numeric
    LANGUAGE sql STABLE
    AS $$
    SELECT public.fn_calc_amount_of_delay(
        p_dt_work_days::bigint,
        p_dt_total_days::bigint,
        p_unit_code,
        p_value,
        p_balance
    );
$$;

CREATE FUNCTION public.fn_calc_amount_of_delay(p_dt_work_days bigint, p_dt_total_days bigint, p_unit_code text, p_value numeric, p_balance numeric) RETURNS numeric
    LANGUAGE sql STABLE
    AS $$
    SELECT CASE
        WHEN GREATEST(COALESCE(p_balance, 0), 0) <= 0 THEN 0

        WHEN p_unit_code = 'rub_per_workday'
            THEN GREATEST(COALESCE(p_dt_work_days, 0), 0)::numeric
                 * COALESCE(p_value, 0)

        WHEN p_unit_code = 'rub_per_calendar_day'
            THEN GREATEST(COALESCE(p_dt_total_days, 0), 0)::numeric
                 * COALESCE(p_value, 0)

        WHEN p_unit_code = 'percent_per_workday'
            THEN (
                GREATEST(COALESCE(p_dt_work_days, 0), 0)::numeric
                * COALESCE(p_value, 0)
                * GREATEST(COALESCE(p_balance, 0), 0)
            ) / 100.0

        WHEN p_unit_code = 'percent_per_calendar_day'
            THEN (
                GREATEST(COALESCE(p_dt_total_days, 0), 0)::numeric
                * COALESCE(p_value, 0)
                * GREATEST(COALESCE(p_balance, 0), 0)
            ) / 100.0

        WHEN p_unit_code = 'percent_per_year'
            THEN (
                GREATEST(COALESCE(p_dt_total_days, 0), 0)::numeric
                * COALESCE(p_value, 0)
                * GREATEST(COALESCE(p_balance, 0), 0)
            ) / (100.0 * 365.0)

        ELSE 0
    END;
$$;

CREATE FUNCTION public.fn_get_comment(p_session_id text, p_dt date) RETURNS text
    LANGUAGE plpgsql
    AS $$
DECLARE
  result text;
BEGIN
  /*
    Логика:
    1) Берём комментарии из public.accruals за p_dt и p_session_id.
    2) Берём комментарии из public.payments за p_dt и p_session_id.
    3) Исключаем пустые и NULL-комментарии.
    4) Склеиваем через '; ' в порядке: сначала accruals, потом payments.
    5) Если ничего нет — возвращаем пустую строку ''.
  */
  SELECT COALESCE(
           STRING_AGG(u.c, '; ' ORDER BY u.src),
           ''
         )
    INTO result
  FROM (
    SELECT btrim(a.comment) AS c, 1 AS src
    FROM public.accruals a
    WHERE a.session_id = p_session_id
      AND a.dt::date = p_dt
      AND NULLIF(btrim(a.comment), '') IS NOT NULL

    UNION ALL

    SELECT btrim(pay.comment) AS c, 2 AS src
    FROM public.payments pay
    WHERE pay.session_id = p_session_id
      AND pay.dt::date = p_dt
      AND NULLIF(btrim(pay.comment), '') IS NOT NULL
  ) AS u;

  RETURN result;
END;
$$;

CREATE FUNCTION public.fn_get_indicator_unit(p_session_id text, p_kind text, p_dt date) RETURNS text
    LANGUAGE sql STABLE
    AS $$
  SELECT COALESCE(
           (
             SELECT i.unit_code
             FROM public.indicators i
             WHERE i.session_id = p_session_id
               AND i.kind = p_kind
               AND i.dt::date <= p_dt
               AND NULLIF(btrim(i.unit_code), '') IS NOT NULL
             ORDER BY i.dt DESC
             LIMIT 1
           ),
           (
             SELECT ik.default_unit_code
             FROM public.indicator_kinds ik
             WHERE ik.code = p_kind
             LIMIT 1
           ),
           ''
         );
$$;

CREATE FUNCTION public.fn_get_indicator_value(p_session_id text, p_kind text, p_dt date) RETURNS numeric
    LANGUAGE sql STABLE
    AS $$
  SELECT COALESCE(
           (
             SELECT i.value
             FROM public.indicators i
             WHERE i.session_id = p_session_id
               AND i.kind = p_kind
               AND i.dt::date <= p_dt::date
               AND i.value IS NOT NULL
             ORDER BY i.dt DESC
             LIMIT 1
           ),
           0::numeric
         );
$$;

SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE TABLE public.accruals (
    id bigint NOT NULL,
    session_id text NOT NULL,
    dt date NOT NULL,
    amount numeric(14,2) NOT NULL,
    comment text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE SEQUENCE public.accruals_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.accruals_id_seq OWNED BY public.accruals.id;

CREATE TABLE public.indicators (
    id bigint NOT NULL,
    session_id text NOT NULL,
    kind text NOT NULL,
    dt date NOT NULL,
    value numeric(14,6) NOT NULL,
    unit_code text,
    comment text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT indicators_ruble_units_penalty_only CHECK (((unit_code <> ALL (ARRAY['rub_per_calendar_day'::text, 'rub_per_workday'::text])) OR (kind = 'penalty'::text)))
);

CREATE TABLE public.payments (
    id bigint NOT NULL,
    session_id text NOT NULL,
    dt date NOT NULL,
    amount numeric(14,2) NOT NULL,
    comment text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE VIEW public.all_acc_pay AS
 SELECT session_id,
    dt,
    sum(accrued) AS accrued,
    sum(paid) AS paid,
    (sum(accrued) - sum(paid)) AS remains
   FROM ( SELECT accruals.session_id,
            accruals.dt,
            accruals.amount AS accrued,
            (0)::numeric AS paid
           FROM public.accruals
          WHERE (accruals.amount >= (0)::numeric)
        UNION ALL
         SELECT accruals.session_id,
            accruals.dt,
            (0)::numeric AS accrued,
            (- accruals.amount) AS paid
           FROM public.accruals
          WHERE (accruals.amount < (0)::numeric)
        UNION ALL
         SELECT payments.session_id,
            payments.dt,
            (0)::numeric AS accrued,
            payments.amount AS paid
           FROM public.payments
          WHERE (payments.amount >= (0)::numeric)
        UNION ALL
         SELECT payments.session_id,
            payments.dt,
            (- payments.amount) AS accrued,
            (0)::numeric AS paid
           FROM public.payments
          WHERE (payments.amount < (0)::numeric)
        UNION ALL
         SELECT indicators.session_id,
            indicators.dt,
            (0)::numeric AS accrued,
            (0)::numeric AS paid
           FROM public.indicators) t
  GROUP BY session_id, dt;

CREATE TABLE public.indicator_units (
    code text NOT NULL,
    title text NOT NULL,
    title_short text NOT NULL,
    description text
);

CREATE VIEW public.all_balance AS
 SELECT session_id,
    dt,
    accrued,
    paid,
    remains,
    balance,
    dt_end,
    comment,
    penalty_value,
    penalty_unit,
    cb_rate_value,
    cb_rate_unit,
    avg_loan_rate_value,
    avg_loan_rate_unit,
    yield_rate_value,
    yield_rate_unit,
    dt_work_days,
    dt_total_days,
    public.fn_calc_amount_of_delay(dt_work_days, (dt_total_days)::bigint, penalty_unit, penalty_value, balance) AS penalty_amount,
    public.fn_calc_amount_of_delay(dt_work_days, (dt_total_days)::bigint, cb_rate_unit, cb_rate_value, balance) AS cb_rate_amount,
    public.fn_calc_amount_of_delay(dt_work_days, (dt_total_days)::bigint, avg_loan_rate_unit, avg_loan_rate_value, balance) AS avg_loan_rate_amount,
    public.fn_calc_amount_of_delay(dt_work_days, (dt_total_days)::bigint, yield_rate_unit, yield_rate_value, balance) AS yield_rate_amount,
        CASE
            WHEN (penalty_unit = ANY (ARRAY['percent_per_workday'::text, 'rub_per_workday'::text])) THEN (dt_work_days)::integer
            ELSE dt_total_days
        END AS penalty_quantity,
        CASE
            WHEN (cb_rate_unit = ANY (ARRAY['percent_per_workday'::text, 'rub_per_workday'::text])) THEN (dt_work_days)::integer
            ELSE dt_total_days
        END AS cb_rate_quantity,
        CASE
            WHEN (avg_loan_rate_unit = ANY (ARRAY['percent_per_workday'::text, 'rub_per_workday'::text])) THEN (dt_work_days)::integer
            ELSE dt_total_days
        END AS avg_loan_rate_quantity,
        CASE
            WHEN (yield_rate_unit = ANY (ARRAY['percent_per_workday'::text, 'rub_per_workday'::text])) THEN (dt_work_days)::integer
            ELSE dt_total_days
        END AS yield_rate_quantity,
    COALESCE(( SELECT d.title_short
           FROM public.indicator_units d
          WHERE (d.code = c.penalty_unit)), ''::text) AS penalty_unit_title_short,
    COALESCE(( SELECT d.title_short
           FROM public.indicator_units d
          WHERE (d.code = c.cb_rate_unit)), ''::text) AS cb_rate_unit_title_short,
    COALESCE(( SELECT d.title_short
           FROM public.indicator_units d
          WHERE (d.code = c.avg_loan_rate_unit)), ''::text) AS avg_loan_rate_unit_title_short,
    COALESCE(( SELECT d.title_short
           FROM public.indicator_units d
          WHERE (d.code = c.yield_rate_unit)), ''::text) AS yield_rate_unit_title_short
   FROM ( SELECT b.session_id,
            b.dt,
            b.accrued,
            b.paid,
            b.remains,
            b.balance,
            b.dt_end,
            b.comment,
            b.penalty_value,
            b.penalty_unit,
            b.cb_rate_value,
            b.cb_rate_unit,
            b.avg_loan_rate_value,
            b.avg_loan_rate_unit,
            b.yield_rate_value,
            b.yield_rate_unit,
            ( SELECT count(*) AS count
                   FROM generate_series((b.dt)::timestamp with time zone, (b.dt_end)::timestamp with time zone, '1 day'::interval) g(day)
                  WHERE (EXTRACT(isodow FROM g.day) < (6)::numeric)) AS dt_work_days,
            GREATEST(0, ((b.dt_end - b.dt) + 1)) AS dt_total_days
           FROM ( SELECT a.session_id,
                    a.dt,
                    a.accrued,
                    a.paid,
                    a.remains,
                    sum(COALESCE(a.remains, (0)::numeric)) OVER (PARTITION BY a.session_id ORDER BY a.dt ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance,
                    COALESCE((lead(a.dt) OVER (PARTITION BY a.session_id ORDER BY a.dt) - 1), a.dt) AS dt_end,
                    public.fn_get_comment(a.session_id, a.dt) AS comment,
                    public.fn_get_indicator_value(a.session_id, 'penalty'::text, a.dt) AS penalty_value,
                    public.fn_get_indicator_unit(a.session_id, 'penalty'::text, a.dt) AS penalty_unit,
                    public.fn_get_indicator_value(a.session_id, 'cb_rate'::text, a.dt) AS cb_rate_value,
                    public.fn_get_indicator_unit(a.session_id, 'cb_rate'::text, a.dt) AS cb_rate_unit,
                    public.fn_get_indicator_value(a.session_id, 'avg_loan_rate'::text, a.dt) AS avg_loan_rate_value,
                    public.fn_get_indicator_unit(a.session_id, 'avg_loan_rate'::text, a.dt) AS avg_loan_rate_unit,
                    public.fn_get_indicator_value(a.session_id, 'yield_rate'::text, a.dt) AS yield_rate_value,
                    public.fn_get_indicator_unit(a.session_id, 'yield_rate'::text, a.dt) AS yield_rate_unit
                   FROM public.all_acc_pay a
                  ORDER BY a.dt) b) c;

CREATE TABLE public.calculation_settings (
    session_id text NOT NULL,
    indicator_cutoff_date date,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    report_document_title text
);

CREATE TABLE public.indicator_kinds (
    code text NOT NULL,
    title text NOT NULL,
    title_short text NOT NULL,
    description text,
    default_unit_code text
);

CREATE SEQUENCE public.indicators_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.indicators_id_seq OWNED BY public.indicators.id;

CREATE SEQUENCE public.payments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.payments_id_seq OWNED BY public.payments.id;

ALTER TABLE ONLY public.accruals ALTER COLUMN id SET DEFAULT nextval('public.accruals_id_seq'::regclass);

ALTER TABLE ONLY public.indicators ALTER COLUMN id SET DEFAULT nextval('public.indicators_id_seq'::regclass);

ALTER TABLE ONLY public.payments ALTER COLUMN id SET DEFAULT nextval('public.payments_id_seq'::regclass);

ALTER TABLE ONLY public.accruals
    ADD CONSTRAINT accruals_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.calculation_settings
    ADD CONSTRAINT calculation_settings_pkey PRIMARY KEY (session_id);

ALTER TABLE ONLY public.indicator_kinds
    ADD CONSTRAINT indicator_kinds_pkey PRIMARY KEY (code);

ALTER TABLE ONLY public.indicator_units
    ADD CONSTRAINT indicator_units_pkey PRIMARY KEY (code);

ALTER TABLE ONLY public.indicators
    ADD CONSTRAINT indicators_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);

CREATE INDEX idx_accruals_session_dt ON public.accruals USING btree (session_id, dt);

CREATE INDEX idx_indicators_session_kind_dt ON public.indicators USING btree (session_id, kind, dt);

CREATE INDEX idx_payments_session_dt ON public.payments USING btree (session_id, dt);

ALTER TABLE ONLY public.indicator_kinds
    ADD CONSTRAINT indicator_kinds_default_unit_code_fkey FOREIGN KEY (default_unit_code) REFERENCES public.indicator_units(code);

ALTER TABLE ONLY public.indicators
    ADD CONSTRAINT indicators_kind_fkey FOREIGN KEY (kind) REFERENCES public.indicator_kinds(code);

ALTER TABLE ONLY public.indicators
    ADD CONSTRAINT indicators_unit_code_fkey FOREIGN KEY (unit_code) REFERENCES public.indicator_units(code);

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

INSERT INTO public.indicator_units VALUES ('percent_per_year', '% в год', '%/год', 'Годовая ставка, % годовых.');
INSERT INTO public.indicator_units VALUES ('percent_per_calendar_day', '% за каждый календарный день', '%/день', 'Процент, начисляемый за каждый календарный день.');
INSERT INTO public.indicator_units VALUES ('percent_per_workday', '% за каждый рабочий день', '%/р.день', 'Процент, начисляемый за каждый рабочий день.');
INSERT INTO public.indicator_units VALUES ('rub_per_calendar_day', 'руб. за каждый календарный день', 'руб./день', 'Фиксированная сумма в рублях, начисляемая за каждый календарный день.');
INSERT INTO public.indicator_units VALUES ('rub_per_workday', 'руб. за каждый рабочий день', 'руб./р. день', 'Фиксированная сумма в рублях, начисляемая за каждый рабочий день (понедельник–пятница).');

INSERT INTO public.indicator_kinds VALUES ('penalty', 'Неустойка', 'Неустойка', 'Штрафы/пени по обязательствам', 'percent_per_calendar_day');
INSERT INTO public.indicator_kinds VALUES ('cb_rate', 'Ключевая ставка ЦБ РФ', 'Кл. ставка', 'Официальная ключевая ставка Банка России', 'percent_per_year');
INSERT INTO public.indicator_kinds VALUES ('avg_loan_rate', 'Средняя ставка по кредитам', 'Ср. ставка', 'Среднерыночная ставка кредитования', 'percent_per_year');
INSERT INTO public.indicator_kinds VALUES ('yield_rate', 'Процент доходности', 'Доходность', 'Процент доходности (ROI, IRR и т.п.)', 'percent_per_year');
