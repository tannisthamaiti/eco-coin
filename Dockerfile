FROM node:20-slim AS builder

# Install pnpm
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

WORKDIR /app

# Copy the entire monorepo (mobile is excluded via .dockerignore)
COPY . .

# Create a stub for mobile so pnpm workspace doesn't complain
RUN mkdir -p apps/mobile && echo '{"name":"mobile","version":"1.0.0","private":true}' > apps/mobile/package.json

# Install only the deps that exist (mobile is stubbed, so its deps are skipped)
RUN pnpm install --no-frozen-lockfile

# Build the shared package and the api
RUN pnpm run build --filter api...

FROM node:20-slim AS runner

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

WORKDIR /app

# Copy the entire built monorepo from builder
COPY --from=builder /app .

# Set working directory to the API app
WORKDIR /app/apps/api

# Expose the API port
EXPOSE 3001

# Start the application
CMD ["pnpm", "run", "start"]
