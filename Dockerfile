FROM node:26.13.0-alpine3.24 AS development
USER node
WORKDIR /home/node

FROM node:26.13.0-alpine3.24 AS build
USER node
WORKDIR /home/node
COPY --chown=node:node . .
RUN npm install && npm run build

FROM node:26.13.0-alpine3.24 AS production
RUN apk add --no-cache curl
USER node
WORKDIR /home/node
# créé ici par "node" : le volume uploads_data hérite de ce propriétaire (sinon root, et l'API ne peut pas écrire)
RUN mkdir -p /home/node/uploads

COPY --from=build --chown=node:node /home/node/apps/api/dist /home/node/dist
COPY --from=build --chown=node:node /home/node/package*.json /home/node/
RUN npm install --omit=dev

CMD [ "node", "dist/index.js" ]
EXPOSE 8000
