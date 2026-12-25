# One image for both the website and the worker. They differ only in the command.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM ubuntu:24.04
# Ubuntu's ffmpeg includes libass (captions) and flite (the free draft voice).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=build /usr/local/bin/node /usr/local/bin/
COPY --from=build /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm
WORKDIR /app
ENV NODE_ENV=production STORAGE_DIR=/data
COPY --from=build --chown=ubuntu:ubuntu /app ./
RUN mkdir -p /data && chown ubuntu:ubuntu /data
USER ubuntu
EXPOSE 3000
CMD ["npm", "run", "start"]
