.PHONY: start test backend-setup generate migrate start-backend start-web smoke-test

start:
	npm start

test:
	npm test

backend-setup:
	@test -e backend/.env || cp backend/.env.example backend/.env
	@echo "Set DATABASE_URL and both JWT secrets in backend/.env."
	npm --prefix backend ci

generate:
	npm --prefix backend run prisma:generate

migrate:
	cd backend && npx --no-install prisma migrate deploy

start-backend:
	npm --prefix backend run build
	npm --prefix backend start

start-web:
	npm --prefix web-app run dev

smoke-test:
	npm run smoke
