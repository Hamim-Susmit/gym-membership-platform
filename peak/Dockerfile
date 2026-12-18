FROM node:24-bookworm-slim
WORKDIR /app
COPY community.js recovery.js enterprise.js server.js store.js wellness.js foods.json database.js stripe.js schema.sql ./
COPY public/ public/
COPY vendor/ vendor/
RUN mkdir /data && chown node:node /data
ENV DEMO=0 HOST=0.0.0.0 DB_FILE=/data/peak.sqlite
USER node
EXPOSE 3000
CMD ["node","server.js"]
