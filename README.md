# Node-Babylone-Corentin-Aurore

Framework HTTP Node.js écrit from scratch en TypeScript (`packages/framework`), et une API de carnet de voyage partagé construite uniquement avec ce framework (`apps/api`).

- **API en ligne :** https://projet-node.ildevertapps.com
- **Équipe :** Babylone, Corentin, Aurore

## Sommaire

1. Structure du dépôt
2. Installation et développement local
3. Commandes
4. Le framework
5. L'API métier
6. Sécurité
7. Choix techniques
8. Déploiement Docker

---

## 1. Structure du dépôt

```
packages/framework/       le framework (réutilisable, aucun code métier)
  src/                    kernel, routeur, middlewares, validation, query builder, upload, auth
  tests/                  tests vitest du framework
apps/api/                 l'application métier (utilise uniquement le framework)
  src/                    config, routes, contrôleurs
  sql/                    schéma de la base (01_ à 05_, exécutés dans cet ordre)
compose.yaml              PostgreSQL pour le développement local
compose.production.yaml   production : API + PostgreSQL
Dockerfile                image multi-étapes
```

Monorepo npm (workspaces) : l'app importe `@node-project/framework` depuis les sources, une modification du framework est visible immédiatement, sans publication.

**Dépendances** (uniquement celles autorisées par le sujet) :
- production : `pg`, `bcryptjs`, `jsonwebtoken` (+ `@types/pg`, `@types/jsonwebtoken`)
- développement : `typescript`, `@types/node`, `rolldown`, `vitest`, `tsx`

## 2. Installation et développement local

Prérequis : Node.js 26.13.0+, Docker, `openssl`.

1. `npm install`
2. `cp -n .env.example .env`, puis remplir `POSTGRES_PASSWORD`, `DATABASE_URL` (même mot de passe) et `JWT_SECRET` (`openssl rand -hex 32`)
3. `docker compose up -d postgres` : PostgreSQL 17 sur `127.0.0.1:5433`
4. `npm run dev` : l'API démarre sur `http://127.0.0.1:8000` (tsx relance à chaque modification)
5. Vérifier : `curl http://127.0.0.1:8000/health` → `{"status":"ok"}`

**Tables** : `apps/api/sql/` est monté dans `/docker-entrypoint-initdb.d/`. PostgreSQL exécute ces scripts automatiquement au premier démarrage, quand le volume est vide. Pour une base déjà existante, exécuter un fichier à la main :

```bash
docker compose exec -T postgres psql -U travel_user -d travel_db -v ON_ERROR_STOP=1 < apps/api/sql/<fichier>.sql
```

`docker compose down -v` supprime le volume, donc toutes les données.

**Administrateur** : aucune route ne permet de choisir son rôle. Pour promouvoir un compte : `UPDATE users SET role = 'admin' WHERE email = '…';`, puis se reconnecter (le rôle est dans le jeton).

Toutes les variables sont documentées dans `.env.example` et lues à un seul endroit : `apps/api/src/config.ts`. Le kernel refuse de démarrer si une valeur est absente ou incohérente, en nommant la valeur fautive.

## 3. Commandes

| Commande | Rôle |
|---|---|
| `npm run dev` | lance l'API avec tsx, sans build |
| `npm test` | tests du framework (vitest) |
| `npm run test:coverage` | tests et couverture (seuil de 100 % : à configurer) |
| `npm run typecheck` | vérification des types (`tsc --noEmit`), distincte du build |
| `npm run build` | build rolldown → `apps/api/dist/index.js` |
| `npm start` | lance la sortie de build |

Seul le framework est testé. Chaque test est isolé : registre de routes vidé, configuration recréée, aucun serveur partagé.

## 4. Le framework

| Brique | Ce qu'elle fait |
|---|---|
| **Kernel** (`createKernel`) | valide la configuration, ouvre la base, démarre le serveur, arrêt gracieux sur `SIGTERM` / `SIGINT` |
| **Routeur** (`Router`) | paramètres `{id}`, `{nom}.json`, `{chemin*}` ; route statique prioritaire ; routes nommées et génération d'URL ; groupes imbriqués (préfixe, middlewares, nom) ; versions (`v1` par défaut) ; 404, et 405 avec `Allow` |
| **Middlewares** | chaîne en oignon (`next()`), ordre global → groupe → route, réponse envoyée une seule fois |
| **Middlewares fournis** | `rateLimit` (fenêtre glissante, 429 + `Retry-After`), `logger`, `compression` (gzip/deflate, seuil, `Vary`), `errorHandler`, `cors`, `securityHeaders`, `bodyParser`, `authenticate`, `requireRole`, `metrics` |
| **Validation** (`v`) | chaînes, nombres, booléens, énumérations, tableaux, objets, optionnels et valeurs par défaut ; clés non déclarées retirées ; 422 détaillé champ par champ |
| **Query Builder** | select, where, jointures, agrégations, groupBy, tri, pagination, insert/update/delete, transactions ; valeurs toujours en paramètres liés, identifiants vérifiés |
| **Fichiers** | `parseUpload` (type vérifié sur les premiers octets, taille limitée), `saveFile` (nom généré), `serveFile` (streaming, refus de sortir du répertoire) |
| **Auth** | `hashPassword` / `verifyPassword` (bcrypt), `signToken` / `verifyToken` (JWT HS256, expiration vérifiée) |
| **Réponses** | JSON par défaut ; `text`, `html`, `xml` fournis ; tout autre format ajoutable avec `registerFormat` (CSV, YAML…) |

Exemple d'utilisation :

```ts
import { Router, createKernel, errorHandler, logger, requireRole, v, HttpError } from "@node-project/framework";
import type { Controller } from "@node-project/framework";
import { config } from "./config.ts";

const postSchema = v.object({ title: v.string().min(1).max(100), tags: v.array(v.string()).default([]) });

const showUser: Controller = async ({ params, db }) => {
    const user = await db.table("users").select("id", "display_name").where("id", params.userId).first();
    if (user === undefined) throw new HttpError(404, "NOT_FOUND", "User not found");
    return { status: 200, body: { user }, headers: {}, format: "json" };
};

const createPost: Controller = ({ body }) => {
    const post = postSchema.parse(body); // 422 si invalide ; post est typé { title: string; tags: string[] }
    return { status: 201, body: { post }, headers: {}, format: "json" };
};

Router.get("/users/{userId}", showUser).name("users.show");
Router.group({ prefix: "/admin", name: "admin.", middlewares: [requireRole("admin")] }, () => {
    Router.post("/posts", createPost).name("posts.create"); // POST /v1/admin/posts, nom "admin.posts.create"
});
Router.url("users.show", { userId: 42 }, "v1"); // "/v1/users/42"

export const kernel = createKernel(config, { middlewares: [logger(), errorHandler()] });
await kernel.start();
```

Format d'erreur unique, y compris pour le routeur et les middlewares :

```json
{ "error": { "status": 422, "code": "VALIDATION_ERROR", "message": "Validation failed", "details": [ { "field": "body.email", "message": "…", "code": "INVALID_FORMAT" } ] } }
```

## 5. L'API métier

Une route sans version est servie en `v1`. Toutes les listes sont paginées (`limit` ramené à 50 au maximum).

| Méthode | Route | Accès | Description |
|---|---|---|---|
| GET | `/health`, `/metrics` | public | état de l'API ; compteurs (requêtes, statuts, 429, compression, durées) |
| POST | `/v1/auth/register`, `/v1/auth/login` | public | inscription ; connexion → jeton |
| GET / PATCH | `/v1/auth/me` | connecté | profil courant ; modification du nom et de l'avatar |
| GET | `/v1/users/{userId}/avatar` | public | avatar, en streaming |
| GET | `/v1/admin/users` | admin | liste des utilisateurs |
| GET | `/v1/journeys`, `/v2/journeys` | public | liste filtrée (`author`, `visibility`, `search`, `sort`) ; v2 = forme détaillée |
| GET | `/v1/journeys/{id}`, `/v2/journeys/{id}` | public | détail ; v2 ajoute commentaires et étapes complètes |
| POST / PATCH / DELETE | `/v1/journeys[/{id}]` | propriétaire | création, modification, suppression d'un carnet |
| GET | `/v1/journeys/{id}/cover`, `…/steps/{stepId}/photo` | public | images en streaming |
| POST / PATCH | `/v1/journeys/{id}/steps[/{stepId}/position]` | propriétaire | ajout d'une étape ; réordonnancement |
| GET / POST / DELETE | `/v1/journeys/{id}/comments[/{commentId}]` | connecté | liste, ajout, suppression logique |

« Public » : un jeton reste accepté, et donne accès en plus à ses propres carnets privés.

## 6. Sécurité

- Mots de passe hachés avec bcrypt (coût configurable, sel par utilisateur), jamais stockés, journalisés ni renvoyés en clair.
- JWT signé et vérifié à chaque requête. 401 : jeton absent, invalide ou expiré. 403 : rôle insuffisant. 404 plutôt que 403 sur une ressource d'autrui.
- L'auteur d'un carnet ou d'un commentaire est toujours déduit du jeton, jamais du corps de la requête.
- En-têtes de sécurité, CORS configurable, taille du corps limitée, validation de toute entrée.
- Erreur interne : message générique, jamais la pile d'appels ni le message du pilote de base.
- Secrets uniquement par variables d'environnement ; `.env` et `.env.*` sont exclus par `.gitignore`.
- Aucune directive de suppression d'erreur TypeScript.

## 7. Choix techniques

- **Le rôle est inscrit dans le jeton** : un changement de rôle prend effet à la reconnexion.
- **`authenticate({ optional: true })` est global** : les visiteurs anonymes sont acceptés, mais un jeton invalide est toujours refusé.
- **Rate limit en fenêtre glissante**, nettoyé par un minuteur d'expiration par IP plutôt qu'un `setInterval` global.
- **Les métriques sont en mémoire** et repartent de zéro au redémarrage.

## 8. Déploiement Docker

Sur le VPS, nginx reçoit le HTTPS (certificat certbot) et transmet à l'API. `compose.production.yaml` lance :

- **`node`** : image de production (sortie rolldown seule, sans sources TypeScript, utilisateur non-root), publiée uniquement sur `127.0.0.1:8001`, healthcheck sur `/health`, uploads dans le volume `uploads_data` ;
- **`postgres`** : aucun port publié, données dans le volume `postgres_data`, tables créées au premier démarrage.

Arrêt gracieux : sur `SIGTERM` (`docker compose down`, redémarrage), le kernel cesse d'accepter des connexions, termine les requêtes en cours, ferme la base, puis le processus sort.

### Mise en production

1. `cp .env.example .env.production`, puis remplir : mot de passe PostgreSQL fort, `DATABASE_URL=postgres://travel_user:<mdp>@postgres:5432/travel_db`, nouveau `JWT_SECRET`, `TRUST_PROXY=true`.
2. Lancer :
   ```bash
   docker compose --env-file .env.production -f compose.production.yaml up -d --build --wait
   ```
   `--wait` fait échouer le déploiement si un healthcheck est mauvais.
3. nginx (`server_name projet-node.ildevertapps.com`) :
   ```nginx
   client_max_body_size 5m;
   location / {
       proxy_pass http://127.0.0.1:8001;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
   }
   ```
   puis `sudo certbot --nginx -d projet-node.ildevertapps.com` pour le HTTPS.
4. Redémarrage automatique : `sudo systemctl enable docker nginx` (les conteneurs sont en `restart: unless-stopped`).
5. Vérifier : `curl https://projet-node.ildevertapps.com/health`

### Commandes utiles

```bash
docker compose --env-file .env.production -f compose.production.yaml ps         # état et santé
docker compose --env-file .env.production -f compose.production.yaml logs -f node
docker compose --env-file .env.production -f compose.production.yaml down       # arrêt (données conservées)
```
