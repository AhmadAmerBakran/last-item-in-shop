CREATE TABLE IF NOT EXISTS products (
    id integer PRIMARY KEY,
    name text NOT NULL,
    stock integer NOT NULL
);
CREATE TABLE IF NOT EXISTS purchases (
    product_id integer REFERENCES products(id),
    customer text NOT NULL,
    PRIMARY KEY (product_id, customer)
);
