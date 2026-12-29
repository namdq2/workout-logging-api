# One image for the API and for the migration.
FROM node:22.24.0-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS build
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM base AS production-libraries
RUN npm ci --omit=dev

FROM base
ENV NODE_ENV=production
COPY --from=production-libraries /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
# This user comes with the base image. The files belong to root, so the API cannot change them.
USER node
# Not through npm, so that the signal to stop reaches the API directly.
CMD ["node", "dist/main.js"]
