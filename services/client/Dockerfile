# Build stage (node:lts-alpine, digest read 2026-11-15)
FROM node:lts-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Which adapters the bundle wires (src/app/container.ts). Images use the real API and sign-in behind Traefik
# (EN-02-04, #139). Build with --build-arg VITE_ADAPTERS=mock for a backend-free image; `npm run dev` stays mock
# through its own default (src/app/config.ts) unless .env.local says otherwise.
ARG VITE_ADAPTERS=http
ENV VITE_ADAPTERS=${VITE_ADAPTERS}
# `landing` builds the landing-only site (front page only, no sign-in, no backend calls) for a host with no backend.
# Leave unset (`full`) for dev, local and the full production stack.
ARG VITE_SITE_MODE=full
ENV VITE_SITE_MODE=${VITE_SITE_MODE}
RUN npm run build

# Runtime stage (nginx:stable-alpine, digest read 2026-11-15)
FROM nginx:1.30.7-alpine@sha256:caf4e1e032a20f9c3c5e28fc7f25ffd768ad8677b4975c54193075997b3a97e3
# Apply Alpine security updates released after the base image was built.
RUN apk upgrade --no-cache
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
