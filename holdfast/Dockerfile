FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

# Distroless: no shell and no package manager in what runs
FROM gcr.io/distroless/nodejs24-debian13:nonroot
ENV NODE_ENV=production NODE_EXTRA_CA_CERTS=/app/rds.pem
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# Lets Node check the identity of an Amazon RDS database
ADD --chmod=444 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem ./rds.pem
COPY package.json ./
COPY src ./src
COPY db ./db
COPY web ./web
# The stand-in shop, used by the demo and the crash tests
COPY chaos/services.ts ./chaos/services.ts
EXPOSE 8080
ENTRYPOINT ["/nodejs/bin/node", "src/main.ts"]
CMD ["api"]
