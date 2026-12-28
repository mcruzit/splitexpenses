sh-backend:
	docker compose exec backend sh

sh-frontend:
	docker compose exec frontend sh

sh-db:
	docker compose exec db sh

up:
	docker compose up -d

up-build:
	docker compose up -d --build

down:
	docker compose down

stop:
	docker compose stop

restart:
	docker compose restart

ps:
	docker compose ps

test-backend:
	docker build --target builder -t gastos-backend-builder ./backend
	docker run --rm gastos-backend-builder cargo test --lib

test-integration:
	@set -e; \
	docker compose up -d --wait db; \
	. ./.env; \
	TEST_DB="splitexpenses_test"; \
	NETWORK=$$(docker inspect -f '{{range $$k, $$v := .NetworkSettings.Networks}}{{$$k}} {{end}}' splitexpenses-db | awk '{print $$1}'); \
	docker compose exec -T db psql -U "$$DATABASE_USER" -d postgres -c "DROP DATABASE IF EXISTS $$TEST_DB;"; \
	docker compose exec -T db psql -U "$$DATABASE_USER" -d postgres -c "CREATE DATABASE $$TEST_DB;"; \
	docker build --target builder -t gastos-backend-builder ./backend; \
	STATUS=0; \
	docker run --rm --network "$$NETWORK" \
		-e TEST_DATABASE_URL="postgres://$$DATABASE_USER:$$DATABASE_PASS@db:5432/$$TEST_DB" \
		gastos-backend-builder cargo test --test api_integration -- --nocapture || STATUS=$$?; \
	docker compose exec -T db psql -U "$$DATABASE_USER" -d postgres -c "DROP DATABASE IF EXISTS $$TEST_DB;"; \
	exit $$STATUS
