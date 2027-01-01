.PHONY: help dev up down clean install migrate build test lint typecheck format format-check check

CLIENTS := frontend admin-portal

help: ## List the targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{ printf "  %-13s %s\n", $$1, $$2 }'

# Start Docker containers
up: ## Start Postgres, Redis, MinIO and pgAdmin
	@echo "🚀 Starting Docker containers (Postgres, Redis, MinIO)..."
	@docker compose up -d

# Run all 4 services concurrently with clean color-coded logging
dev: up ## Infrastructure plus backend, games, viewer and admin portal
	@npx -y concurrently -n "BACKEND,GAMES,CLIENT,ADMIN" -c "cyan,yellow,green,magenta" --kill-others \
		"cd backend && go run ./cmd/server" \
		"cd backend && go run ./cmd/games" \
		"cd frontend && npm run dev -- --host 0.0.0.0 --port 5173" \
		"cd admin-portal && npm run dev -- --host 0.0.0.0 --port 3000"

# Stop Docker containers
down: ## Stop the containers
	@echo "🛑 Stopping Docker containers..."
	@docker compose down

# Stop everything (kill tmux sessions and background docker)
clean: down ## Stop the containers and the dev.sh tmux session
	@tmux kill-session -t inox 2>/dev/null || true
	@echo "✨ Cleaned up session and containers."

# --ignore-scripts at the root: its prepare script would install the git hooks,
# whose Go step needs goimports on PATH. Run `npx husky install` to opt in.
install: ## Install every dependency from the lockfiles
	npm ci --ignore-scripts
	@for app in $(CLIENTS); do (cd $$app && npm ci) || exit 1; done
	cd backend && go mod download

migrate: ## Apply database migrations (needs `make up`)
	cd backend && go run ./cmd/migrate --command=up

build: ## Build the backend and both clients
	cd backend && go build ./...
	@for app in $(CLIENTS); do (cd $$app && npm run build) || exit 1; done

test: ## Run every test suite, the backend's with the race detector as in CI
	cd backend && go test -race ./...
	@for app in $(CLIENTS); do (cd $$app && npm test) || exit 1; done

lint: ## go vet and ESLint
	cd backend && go vet ./...
	@for app in $(CLIENTS); do (cd $$app && npm run lint) || exit 1; done

typecheck: ## TypeScript check of both clients, as CI runs it
	@for app in $(CLIENTS); do (cd $$app && npx tsc --noEmit -p tsconfig.app.json) || exit 1; done

PRETTIER_GLOBS := "frontend/**/*.{ts,tsx,js,jsx,css,md}" "admin-portal/**/*.{ts,tsx,js,jsx,css,md}"

format: ## Format Go and client code
	gofmt -w backend
	npx prettier --write $(PRETTIER_GLOBS)

format-check: ## Fail if anything is unformatted
	@unformatted=$$(gofmt -l backend); if [ -n "$$unformatted" ]; then echo "Needs gofmt:"; echo "$$unformatted"; exit 1; fi
	npx prettier --check $(PRETTIER_GLOBS)

check: format-check lint typecheck test ## Everything CI checks before a deploy
