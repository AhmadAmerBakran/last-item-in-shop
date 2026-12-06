# The last item in the shop

A small experiment for Databases for Developers. Two customers read the same stock value and try to buy the last game console. We compare an ordinary update with a conditional update using PostgreSQL at READ COMMITTED.

## Run

Start Docker Desktop and run:

```sh
docker compose up --build -d
```

Open http://localhost:3000. Choose an update and run the experiment automatically or step by step. Run all is useful for repeating the experiment. The next step button lets you stop while B waits for A.

The SQL log shows the statements and parameters, their results and the actual blocking process ID from PostgreSQL. The HTTP panel shows the POST requests and responses. A separate database connection reads the committed stock and purchases at each step. The experiment controls the order of the SQL statements so the race can be reproduced.

To run the tests, finish any active demo and then run:

```sh
docker compose exec app npm test
```

Stop the project with `docker compose down`.

## What to compare

Both sessions start with stock 1. A updates first without committing. B tries to update the same row and waits for A. When A commits, B continues.

Without a stock condition, we expect two purchases and stock -1. With `AND stock > 0`, we expect one purchase, stock 0 and zero rows updated by B. The tests check these expectations, both HTTP demo modes, a normal purchase, a purchase with empty stock and rollback. They print the actual database results.

There is deliberately no nonnegative stock CHECK constraint in this experiment, so we can reproduce the problem. A real shop should also enforce that rule in the database. The demo only handles one product and two customers. It resets the dedicated database on each run. Do not run tests while using the demo.

The recorded test run is in [results.md](results.md).

## Reading

- [PostgreSQL 16: Transaction isolation](https://www.postgresql.org/docs/16/transaction-iso.html)
- [PostgreSQL 16: System information functions](https://www.postgresql.org/docs/16/functions-info.html)
- [PostgreSQL 16: Constraints](https://www.postgresql.org/docs/16/ddl-constraints.html)
