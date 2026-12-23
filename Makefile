PNPM ?= corepack pnpm

.PHONY: help install dev build clean docker-up docker-down migrate seed test quality

help: ## Show this help message
	@echo 'Usage: make [target]'
	@echo ''
	@echo 'Available targets:'
	@awk 'BEGIN {FS = ":.*?## "} /^[a-zA-Z_-]+:.*?## / {printf "  %-15s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Install all dependencies
	$(PNPM) install --frozen-lockfile
	cd services/backend && pip install -r requirements.txt

dev: ## Start development servers
	docker compose up -d --wait postgres redis
	@echo "Waiting for databases..."
	$(MAKE) migrate
	@echo "Starting backend..."
	(cd services/backend && exec uvicorn app.main:app --reload --port 8020) & \
	api_pid=$$!; trap 'kill "$$api_pid" 2>/dev/null || true' EXIT; \
	INTERNAL_API_URL=http://127.0.0.1:8020 $(PNPM) --filter @e-infak/web dev

build: ## Build all packages
	$(PNPM) build

clean: ## Clean build artifacts and dependencies
	$(PNPM) clean
	rm -rf node_modules
	find . -type d -name "__pycache__" -exec rm -rf {} +
	find . -type d -name ".pytest_cache" -exec rm -rf {} +

docker-up: ## Start all services with Docker
	docker compose up -d

docker-down: ## Stop all Docker services
	docker compose down

docker-logs: ## Show Docker logs
	docker compose logs -f

migrate: ## Run database migrations
	cd services/backend && alembic upgrade head

migrate-create: ## Create new migration
	cd services/backend && alembic revision --autogenerate -m "$(message)"

seed: ## Seed demo data
	python scripts/seed_data.py

test: ## Run tests
	cd services/backend && pytest
	$(PNPM) --filter @e-infak/web type-check

quality: ## Run production quality gates
	$(PNPM) --filter @e-infak/web type-check
	cd services/backend && python -m compileall -q app && pytest -q

lint: ## Run linters
	$(PNPM) lint
	cd services/backend && flake8 app

format: ## Format code
	$(PNPM) format
	cd services/backend && black app

db-reset: ## Reset database (WARNING: deletes all data)
	docker compose down -v
	docker compose up -d --wait postgres redis
	$(MAKE) migrate
	make migrate
	make seed
