# syntax=docker/dockerfile:1
FROM node:22-trixie-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends openjdk-21-jre-headless \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g --no-audit --no-fund firebase-tools@15.40.0
WORKDIR /srv/emulator
COPY firebase.json .
RUN mkdir data && chown -R node:node .
USER node
# The jars live in the user's home, so download them as that user.
RUN firebase setup:emulators:firestore && firebase setup:emulators:ui
CMD ["firebase", "emulators:start", "--project", "demo-exama", "--only", "auth,firestore", "--import", "data/export", "--export-on-exit", "data/export"]
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --start-interval=2s \
  CMD ["node", "-e", "Promise.all(['9099','8080','4000'].map((p) => fetch('http://127.0.0.1:' + p))).then((r) => process.exit(r.every((x) => x.ok) ? 0 : 1), () => process.exit(1))"]
