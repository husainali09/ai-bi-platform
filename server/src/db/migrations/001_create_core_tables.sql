-- 001: core e-commerce tables.
-- Runs with search_path set to the project schema (DB_SCHEMA, default "bi"),
-- so table names are unqualified on purpose.
--
-- Relationships:
--   categories 1─* products 1─* order_items *─1 orders *─1 customers
--   orders 1─1 payments
-- Money is NUMERIC(12,2) (exact decimals, USD). Timestamps are TIMESTAMPTZ (stored in UTC).

CREATE TABLE categories (
  id           VARCHAR(20)  PRIMARY KEY,
  name         VARCHAR(100) NOT NULL UNIQUE,
  slug         VARCHAR(100) NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description  TEXT,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id              VARCHAR(20)   PRIMARY KEY,
  sku             VARCHAR(40)   NOT NULL UNIQUE,
  name            VARCHAR(200)  NOT NULL,
  category_id     VARCHAR(20)   NOT NULL REFERENCES categories (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  price           NUMERIC(12,2) NOT NULL CHECK (price > 0),
  cost            NUMERIC(12,2) NOT NULL CHECK (cost >= 0),
  stock_quantity  INTEGER       NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  is_active       BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT products_cost_below_price CHECK (cost <= price)
);
CREATE INDEX products_category_id_idx ON products (category_id);

CREATE TABLE customers (
  id                   VARCHAR(20)  PRIMARY KEY,
  first_name           VARCHAR(100) NOT NULL,
  last_name            VARCHAR(100) NOT NULL,
  email                VARCHAR(254) NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone                VARCHAR(30),
  city                 VARCHAR(100) NOT NULL,
  state                VARCHAR(50)  NOT NULL,
  country              CHAR(2)      NOT NULL,
  region               VARCHAR(50)  NOT NULL,
  segment              VARCHAR(20)  NOT NULL CHECK (segment IN ('consumer', 'small_business', 'corporate')),
  acquisition_channel  VARCHAR(30)  NOT NULL
    CHECK (acquisition_channel IN ('organic_search', 'paid_ads', 'social', 'referral', 'email')),
  signup_date          TIMESTAMPTZ  NOT NULL
);
CREATE UNIQUE INDEX customers_email_lower_key ON customers (lower(email));
CREATE INDEX customers_region_idx ON customers (region);
CREATE INDEX customers_signup_date_idx ON customers (signup_date);

CREATE TABLE orders (
  id                VARCHAR(20)   PRIMARY KEY,
  customer_id       VARCHAR(20)   NOT NULL REFERENCES customers (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  order_date        TIMESTAMPTZ   NOT NULL,
  status            VARCHAR(20)   NOT NULL
    CHECK (status IN ('pending', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded')),
  channel           VARCHAR(20)   NOT NULL CHECK (channel IN ('web', 'mobile_app', 'marketplace')),
  currency          CHAR(3)       NOT NULL DEFAULT 'USD',
  discount_code     VARCHAR(30),
  subtotal          NUMERIC(12,2) NOT NULL CHECK (subtotal >= 0),
  discount          NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  shipping_fee      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),
  tax               NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (tax >= 0),
  total             NUMERIC(12,2) NOT NULL CHECK (total >= 0),
  shipping_city     VARCHAR(100)  NOT NULL,
  shipping_state    VARCHAR(50)   NOT NULL,
  shipping_country  CHAR(2)       NOT NULL,
  CONSTRAINT orders_discount_within_subtotal CHECK (discount <= subtotal),
  CONSTRAINT orders_total_matches_parts CHECK (total = subtotal - discount + shipping_fee + tax)
);
CREATE INDEX orders_customer_id_idx ON orders (customer_id);
CREATE INDEX orders_order_date_idx ON orders (order_date);
CREATE INDEX orders_status_idx ON orders (status);

CREATE TABLE order_items (
  id          VARCHAR(20)   PRIMARY KEY,
  order_id    VARCHAR(20)   NOT NULL REFERENCES orders (id) ON UPDATE CASCADE ON DELETE CASCADE,
  product_id  VARCHAR(20)   NOT NULL REFERENCES products (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantity    INTEGER       NOT NULL CHECK (quantity > 0),
  unit_price  NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  line_total  NUMERIC(12,2) NOT NULL CHECK (line_total >= 0),
  CONSTRAINT order_items_line_total_matches CHECK (line_total = unit_price * quantity),
  CONSTRAINT order_items_one_line_per_product UNIQUE (order_id, product_id)
);
CREATE INDEX order_items_product_id_idx ON order_items (product_id);

CREATE TABLE payments (
  id               VARCHAR(20)   PRIMARY KEY,
  order_id         VARCHAR(20)   NOT NULL UNIQUE REFERENCES orders (id) ON UPDATE CASCADE ON DELETE CASCADE,
  amount           NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  currency         CHAR(3)       NOT NULL DEFAULT 'USD',
  method           VARCHAR(20)   NOT NULL
    CHECK (method IN ('credit_card', 'debit_card', 'paypal', 'apple_pay', 'bank_transfer')),
  status           VARCHAR(20)   NOT NULL CHECK (status IN ('pending', 'completed', 'voided', 'refunded')),
  transaction_ref  VARCHAR(40)   NOT NULL UNIQUE,
  paid_at          TIMESTAMPTZ,
  refunded_at      TIMESTAMPTZ,
  CONSTRAINT payments_paid_at_matches_status CHECK ((status = 'pending') = (paid_at IS NULL)),
  CONSTRAINT payments_refunded_at_matches_status CHECK ((status = 'refunded') = (refunded_at IS NOT NULL)),
  CONSTRAINT payments_refund_after_payment CHECK (refunded_at IS NULL OR refunded_at > paid_at)
);
CREATE INDEX payments_status_idx ON payments (status);
CREATE INDEX payments_method_idx ON payments (method);

COMMENT ON TABLE orders IS 'One row per customer order. total = subtotal - discount + shipping_fee + tax.';
COMMENT ON TABLE payments IS 'Exactly one payment per order. Only status = completed counts as revenue.';
