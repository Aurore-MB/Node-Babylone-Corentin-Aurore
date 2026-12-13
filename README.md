# Node-Babylone-Corentin-Aurore

Framework HTTP Node.js écrit from scratch en TypeScript (`packages/framework`), et une API de carnet de voyage partagé construite uniquement avec ce framework (`apps/api`).

- **API en ligne :** https://<domaine-de-production> (à compléter)
- **Équipe :** Babylone, Corentin, Aurore

## Sommaire

1. Structure du dépôt
2. Prérequis
3. Installation et développement local
4. Base de données
5. Commandes
6. Tests et couverture
7. Le framework
8. L'API métier : routes
9. Démonstrations pour la soutenance
10. Sécurité
11. Choix techniques
12. Déploiement Docker avec Traefik
13. Commandes Docker utiles
14. Ressources

---

## 1. Structure du dépôt

```
packages/framework/   le framework (réutilisable, aucun code métier)
  src/                kernel, routeur, middlewares, validation, query builder, upload, auth
  tests/              tests vitest du framework
apps/api/             l'application métier (utilise uniquement le framework)
  src/                config, routes, contrôleurs
  sql/                schéma de la base
compose.yaml          PostgreSQL pour le développement local
compose.production.yaml   déploiement (Traefik + API + PostgreSQL)
Dockerfile            image multi-étapes
```

Monorepo npm (workspaces) : l'app importe `@node-project/framework` directement depuis les sources, et toute modification du framework est visible immédiatement, sans publication.

## 2. Prérequis

- Docker
- Node.js 26.13.0+ pour le développement local
- npm (fourni avec Node.js)
- `openssl`, pour générer le secret JWT 

## 3. Installation et développement local (modifié : `npm install`, `npm run dev`, et l'ordre des étapes ont été ajoutés)

1. Cloner le dépôt
2. Installer les dépendances : `npm install`
3. Créer le fichier d'environnement  et le remplir : `cp -n .env.example .env`
4. Renseigner les variables `POSTGRES_USER`, `POSTGRES_PASSWORD` et `POSTGRES_DB`
5. Compléter `DATABASE_URL` avec les identifiants choisis
6. Générer un secret JWT avec `openssl rand -hex 32` et le copier dans `JWT_SECRET`
7. Dans un terminal, démarrer PostgreSQL : `docker compose up -d postgres`
8. Créer les tables (voir section 4)
9. Lancer l'API en mode développement : `npm run dev` (tsx relance automatiquement le serveur à chaque modification)
10. Vérifier : `curl http://127.0.0.1:8000/health` doit renvoyer `{"status":"ok"}`

Le fichier `.env` contient des secrets et ne doit jamais être versionné : il est exclu par `.gitignore`.

Toutes les variables sont documentées dans `.env.example`. Elles sont lues à un seul endroit : `apps/api/src/config.ts`. Le kernel refuse de démarrer si une valeur est absente ou incohérente, et nomme la valeur fautive.

## 4. Base de données (PostgreSQL)

La base de données PostgreSQL 17 est exécutée avec Docker Compose. Elle est accessible localement sur le port `5433`, uniquement depuis la machine (`127.0.0.1`).

### Démarrer PostgreSQL

`docker compose up -d postgres`

### Vérifier l'état du conteneur

`docker compose ps`

### Créer les tables

(modifié : création automatique) Le dossier `apps/api/sql/` est monté dans `/docker-entrypoint-initdb.d/` du conteneur PostgreSQL (`compose.yaml` et `compose.production.yaml`). PostgreSQL exécute ces scripts **automatiquement au premier démarrage**, quand le volume `postgres_data` est vide. Ensuite, il les ignore.

Les fichiers sont préfixés `01_` à `05_` car PostgreSQL les exécute par ordre alphabétique, et l'ordre compte à cause des clés étrangères :

| Fichier | Contenu | Dépend de |
|---|---|---|
| `01_users.sql` | comptes utilisateurs | — |
| `02_journeys.sql` | carnets | `users` |
| `03_steps.sql` | étapes | `journeys` |
| `04_comments.sql` | commentaires | `journeys`, `users` |
| `05_journey_stats.sql` | table `journey_tags` + vue `journey_stats` | toutes les précédentes |

| Situation | Tables conservées ? |
|---|---|
| Arrêt du serveur Node, `docker compose stop` / `restart`, redémarrage de la machine | oui |
| `docker compose down` | oui (le volume est conservé) |
| `docker compose down -v` | **non** : le volume est supprimé, les scripts seront rejoués au prochain démarrage |

Un volume créé **avant** l'ajout du montage, ou un nouveau fichier SQL ajouté plus tard, n'est pas pris en compte automatiquement. Exécuter alors le fichier à la main :

```bash
docker compose exec -T postgres psql -U travel_user -d travel_db -v ON_ERROR_STOP=1 < apps/api/sql/<fichier>.sql
```

Vérifier : `docker compose exec postgres psql -U travel_user -d travel_db -c '\dt'`

### Accéder à PostgreSQL

`docker compose exec postgres psql -U travel_user -d travel_db`

### Pour tester la base de données (modifié : faute de frappe « ester » corrigée)

Exécuter la requête SQL `SELECT 2 + 2;`. Le résultat attendu est `4`.

### Créer un administrateur

Aucune route ne permet de choisir son rôle : c'est voulu, pour qu'un client ne puisse pas se donner le rôle admin. Pour passer un compte en admin :

```sql
UPDATE users SET role = 'admin' WHERE email = 'adresse@exemple.fr';
```

L'utilisateur doit ensuite se reconnecter, car le rôle est inscrit dans le jeton.

### Arrêter PostgreSQL

`docker compose stop postgres`

Les données sont conservées dans le volume Docker `postgres_data`.

## 5. Commandes

| Commande | Rôle |
|---|---|
| `npm run dev` | lance l'API avec tsx, sans build, avec rechargement automatique |
| `npm test` | lance les tests du framework (vitest) |
| `npm run test:coverage` | tests et rapport de couverture |
| `npm run typecheck` | vérification des types (`tsc --noEmit`), une étape distincte du build |
| `npm run build` | build de production avec rolldown → `apps/api/dist/index.js` |
| `npm start` | lance la sortie de build |

Le build ne vérifie pas les types : `npm run typecheck` doit aussi passer.

## 6. Tests et couverture

- Seul le framework est testé, avec vitest. Le code métier ne l'est pas, comme le prévoit le sujet.
- Chaque test est isolé : registre de routes vidé, configuration et secret générés à chaque fois, aucun serveur partagé.
- Seuil de couverture : 100 %. La commande de test échoue si la couverture descend en dessous (à compléter une fois le seuil configuré).

## 7. Le framework

Courte présentation de chaque brique, avec un exemple d'utilisation :

- **Kernel** (`createKernel`) : validation de la configuration, ouverture de la base, démarrage du serveur, arrêt gracieux sur `SIGTERM` et `SIGINT`
- **Registre de routes** (`Router`) : routes nommées, groupes imbriqués (préfixe, middlewares, préfixe de nom), versionnement, paramètres `{param}`, `{nom}.json` et `{chemin*}`, 404 et 405 avec l'en-tête `Allow`
- **Middlewares** : chaîne en oignon (`next()`), ordre global → groupe → route
  - obligatoires : `rateLimit`, `logger`, `compression`
  - fournis en plus : `errorHandler`, `cors`, `securityHeaders`, `bodyParser`, `authenticate`, `requireRole`, `metrics`
- **Validation** (`v`) : chaînes, nombres, booléens, énumérations, tableaux, objets ; nettoyage des clés non déclarées ; erreur 422 détaillée champ par champ
- **Query Builder** : valeurs toujours passées en paramètres liés, jointures, agrégations, pagination, transactions
- **Fichiers** : `parseUpload`, `saveFile` (nom généré par le serveur), `serveFile` (streaming, refus de sortir du répertoire de stockage)
- **Authentification** : `hashPassword` et `verifyPassword` (bcrypt, coût configurable), `signToken` et `verifyToken` (JWT HS256)

Format d'erreur unique pour toute l'API :

```json
{ "error": { "status": 422, "code": "VALIDATION_ERROR", "message": "Validation failed", "details": [ { "field": "body.email", "message": "…", "code": "INVALID_FORMAT" } ] } }
```

## 8. L'API métier : routes

Une route déclarée sans version est servie en `v1`.

Légende de la colonne Accès :
- **public** : sans jeton
- **public + jeton** : sans jeton, ou avec un jeton pour voir aussi ses éléments privés
- **connecté** : jeton obligatoire
- **admin** : jeton d'un compte admin

### Technique

| Méthode | Route | Accès | Description |
|---|---|---|---|
| GET | `/health` | public | état de l'API, utilisé par le healthcheck Docker |
| GET | `/metrics` | public | compteurs : requêtes, statuts, 429, réponses compressées, durées |

### Comptes

| Méthode | Route | Accès | Description |
|---|---|---|---|
| POST | `/v1/auth/register` | public | inscription `{ email, password, displayName? }` |
| POST | `/v1/auth/login` | public | connexion → `{ token, token_type: "Bearer" }` |
| GET | `/v1/auth/me` | connecté | profil courant : nom, rôle, URL de l'avatar |
| PATCH | `/v1/auth/me` | connecté | multipart : `displayName` et/ou fichier `avatar` |
| GET | `/v1/users/{userId}/avatar` | public | l'avatar, servi en streaming |
| GET | `/v1/admin/users` | admin | liste paginée des utilisateurs |

Déconnexion : le client supprime simplement son jeton. L'expiration (`JWT_EXPIRES_IN`) reste le mécanisme de sécurité.

### Carnets, étapes et commentaires

| Méthode | Route | Accès | Description |
|---|---|---|---|
| GET | `/v1/journeys` et `/v2/journeys` | public + jeton | liste filtrée et paginée (`author`, `visibility`, `search`, `sort`, `limit`, `offset`) |
| GET | `/v1/journeys/{journeyId}` et `/v2/…` | public + jeton | détail ; la v2 ajoute les commentaires et les étapes complètes |
| POST | `/v1/journeys/{journeyId}/steps` | propriétaire | ajout d'une étape (multipart : photo et position) |
| PATCH | `/v1/journeys/{journeyId}/steps/{stepId}/position` | propriétaire | réordonnancement |
| POST | `/v1/journeys/{journeyId}/comments` | connecté | commentaire |
| GET | `/v1/journeys/{journeyId}/comments` | public + jeton | liste paginée, du plus ancien au plus récent |
| DELETE | `/v1/journeys/{journeyId}/comments/{commentId}` | auteur ou propriétaire | suppression logique |

Création, modification et suppression de carnet : routes à compléter.

Toutes les listes sont paginées. Une taille de page supérieure à 50 est ramenée à 50, sans erreur.

## 9. Démonstrations pour la soutenance

Exemples `curl` prêts à copier :

1. **Inscription, connexion, profil** : register → login → `GET /me` avec `Authorization: Bearer <jeton>`
2. **401 contre 403** :
   - `GET /v1/admin/users` sans jeton → 401 avec `WWW-Authenticate: Bearer`
   - avec un jeton `user` → 403
   - avec un jeton `admin` → 200
3. **Même réponse au login** : mauvais mot de passe et compte inexistant → même 401, même temps de réponse
4. **Versionnement** : `/v1/journeys` (forme réduite) et `/v2/journeys` (forme détaillée), côte à côte
5. **Rate limit** : envoyer plus de `RATE_LIMIT_MAX` requêtes → 429 avec `Retry-After`, puis `rateLimited` augmente dans `/metrics`
6. **Compression** : `curl -H "Accept-Encoding: gzip" …` → `Content-Encoding: gzip`, `Vary: Accept-Encoding`, et `compressed` augmente dans `/metrics`
7. **Validation** : un corps invalide → 422 avec le détail ; un champ `role` injecté est ignoré

## 10. Sécurité

- Mots de passe hachés avec bcrypt (coût `PASSWORD_HASH_COST`, un sel par utilisateur). Ils ne sont jamais stockés, journalisés ni renvoyés en clair.
- Jetons JWT signés (HS256) et vérifiés à chaque requête, expiration comprise. L'algorithme est imposé côté serveur.
- 401 : jeton absent, invalide ou expiré. 403 : rôle insuffisant. 404 plutôt que 403 sur une ressource privée, pour ne pas révéler qu'elle existe.
- Inscription avec un email déjà pris : 409 avec un message neutre.
- Connexion : même réponse et même temps de réponse pour un compte inexistant et un mauvais mot de passe.
- En-têtes de sécurité sur toutes les réponses, CORS configurable, taille du corps limitée.
- Upload : type vérifié sur les premiers octets du fichier, taille limitée, nom de fichier généré par le serveur.
- Erreur interne : message générique, jamais la pile d'appels ni le message du pilote de base.
- Secrets uniquement par variables d'environnement. `.env` et `.env.*` sont exclus par `.gitignore`, et aucun secret n'a de valeur par défaut.
- Directives de suppression d'erreur TypeScript : aucune (sinon, la justifier ici, comme l'exige le §2.11).

## 11. Choix techniques

À compléter en équipe. Exemples :

- **Le rôle est inscrit dans le jeton.** Un changement de rôle ne prend effet qu'après une nouvelle connexion, ou à l'expiration du jeton.
- **`authenticate({ optional: true })` est global.** Les routes publiques acceptent les visiteurs anonymes, mais un jeton présent et invalide est toujours refusé.
- **Rate limit en fenêtre glissante**, nettoyé par des minuteurs d'expiration (un par IP), et non par un `setInterval` qui réveillerait tout le processus.
- **Les métriques sont en mémoire.** Elles repartent de zéro à chaque redémarrage.

## 12. Déploiement Docker avec Traefik (modifié : anciennement « Ceci est un Readme par rapport au déploiement Docker du projet avec Traefik »)

Le projet utilise Docker et Compose pour déployer l'application Node.js et TypeScript en production avec :

- Multi-stage build : pour l'optimisation de l'image
- Traefik reverse proxy : la porte d'entrée (HTTP/HTTPS) pour tous les services
- Healthcheck : surveillance automatique de la santé du conteneur
- Limites de ressources : CPU et mémoire contrôlés
- Variables d'environnement : configuration via `.env.production`
- PostgreSQL non exposé publiquement, avec ses données dans un volume nommé (ajouté)
- HTTPS sur un nom de domaine avec Let's Encrypt (ajouté)
- Arrêt gracieux : les requêtes en cours se terminent, la base est fermée (ajouté)

### Ce qu'on retrouve dans cette base de projet (modifié : le titre « suivant le TP de la séance 8 » a été retiré, et la liste est mise à jour)

- Image Docker multi-étapes optimisée (fait)
- Pas de port applicatif exposé directement, une seule porte d'entrée (fait)
- Variables d'environnement dynamiques, dont PORT et HOST (fait)
- Reverse proxy Traefik pour le routage par nom de domaine (fait)
- Conteneur sécurisé : non-root, socket Docker en lecture seule, limites (fait)
- Healthcheck actif (fait)
- Service PostgreSQL et volume nommé en production (fait) (ajouté)
- Tables créées automatiquement au premier démarrage (fait) (ajouté)
- Fichiers téléversés persistants dans le volume `uploads_data` (fait) (ajouté)
- Nom de domaine et email Let's Encrypt lus dans `.env.production` (fait) (ajouté)
- Le déploiement échoue si un healthcheck est mauvais (`--wait`) (fait) (ajouté)
- Production-ready (modifié)

### Étapes de lancement en production (modifié)

Prérequis sur le serveur : Docker et Docker Compose, les ports 80 et 443 ouverts, et un enregistrement DNS de type A qui fait pointer le domaine vers l'IP du serveur (sans lui, Let's Encrypt ne peut pas délivrer le certificat).

1. Cloner le dépôt
2. Créer le fichier d'environnement : `cp .env.example .env.production`, puis le remplir :
   - `HOST=0.0.0.0`
   - `POSTGRES_PASSWORD` : un mot de passe fort, **pas** celui de l'exemple (`openssl rand -hex 24`)
   - `DATABASE_URL=postgres://travel_user:<mot_de_passe>@postgres:5432/travel_db` : l'hôte est `postgres` (le nom du service Docker) et le port interne `5432`, pas `127.0.0.1:5433`
   - `JWT_SECRET` : `openssl rand -hex 32`, une valeur propre au serveur
   - `DOMAIN` : le nom de domaine complet (ex : `projet-node.fr`)
   - `ACME_EMAIL` : une vraie adresse de l'équipe (Let's Encrypt refuse `example.com`)
3. Tout lancer en une commande :
   ```bash
   docker compose --env-file .env.production -f compose.production.yaml up -d --build --wait
   ```
   - `--env-file` : `DOMAIN` et `ACME_EMAIL` sont lus dans `.env.production` (une variable absente arrête la commande avec un message qui la nomme)
   - `--wait` : la commande attend que les healthchecks passent, et **échoue** sinon
4. Vérifier : `curl https://<domaine>/health` doit renvoyer `{"status":"ok"}`
5. Voir les logs : `docker compose --env-file .env.production -f compose.production.yaml logs -f`
6. Redémarrage de la machine : activer Docker au démarrage avec `sudo systemctl enable docker`. Les conteneurs (`restart: unless-stopped`) repartent alors tout seuls. À tester une fois avec `sudo reboot`.

Au premier démarrage, PostgreSQL crée les tables à partir de `apps/api/sql/` (voir section 4).

NB : pas besoin de `npm install` ni de `npm run build` en local pour la production, Docker s'en charge.

### Explication du Dockerfile

Le Dockerfile utilise 3 étapes :

1. `development`
   - Base Node.js pour le développement local, avec l'utilisateur non-root `node` (modifié)
2. `build`
   - Installe toutes les dépendances (dev + prod)
   - Construit l'application avec rolldown : un seul fichier JavaScript, `apps/api/dist/index.js` (modifié : anciennement « Compile TypeScript et JavaScript »)
3. `production`
   - Copie uniquement la sortie de build et les `package*.json`. L'image ne contient pas les sources TypeScript (modifié)
   - Ajoute `curl` pour le healthcheck
   - Installe uniquement les dépendances de production avec `--omit=dev`
   - Tourne avec l'utilisateur non-root `node` (ajouté)

### Docker Compose en production

1. Service `traefik`
   - Rôle : reverse proxy, reçoit toutes les requêtes HTTP et HTTPS
   - Ports : 80 (HTTP, redirigé vers HTTPS) et 443 (HTTPS) (modifié)
   - Config : lit les labels des conteneurs pour router automatiquement
   - Ressources limitées : 0,5 CPU et 256 Mo de RAM
   - Let's Encrypt : HTTPS automatique, sans certificat à gérer
2. Service `node`
   - Build : multi-étapes, cible `production`
   - Ports : aucun port exposé directement (Traefik le trouve via le réseau interne)
   - `TRUST_PROXY=true` : l'IP du client est lue dans `X-Forwarded-For`, posé par Traefik (ajouté)
   - Healthcheck : teste `http://localhost:8000/health` toutes les 10 s (modifié : anciennement `http://localhost:8000/`)
   - Restart : `unless-stopped`, redémarre en cas de crash ou de redémarrage de la machine, sauf arrêt manuel (modifié)
   - Ressources limitées : 0,5 CPU et 512 Mo de RAM
   - Volume `uploads_data` monté sur `/home/node/uploads` : les fichiers téléversés survivent à une reconstruction de l'image (ajouté)
   - `stop_grace_period: 15s` : à l'arrêt, Docker envoie `SIGTERM`, le kernel termine les requêtes en cours et ferme la base (8 s maximum), puis le processus sort ; `SIGKILL` n'arrive qu'après 15 s (ajouté)
3. Service `postgres`
   - PostgreSQL 17, sans port publié : joignable uniquement par l'API, sur le réseau interne de Docker
   - Volume nommé `postgres_data` pour la persistance des données
   - `apps/api/sql/` monté dans `/docker-entrypoint-initdb.d/` : tables créées au premier démarrage (ajouté)
   - Healthcheck `pg_isready` ; l'API ne démarre qu'une fois la base prête (`depends_on` + `service_healthy`)

## 13. Commandes Docker utiles

```bash
# Statut des conteneurs
docker compose --env-file .env.production -f compose.production.yaml ps

# Ressources consommées en temps réel
docker stats

# Santé du healthcheck
docker inspect project | grep -A 10 "Health"

# Logs de l'API
docker logs project

# Logs de Traefik
docker logs traefik

# Logs en direct (modifié : le service s'appelle "node", "project" est le nom du conteneur)
docker compose --env-file .env.production -f compose.production.yaml logs -f node

# Arrêter les services
docker compose --env-file .env.production -f compose.production.yaml down

# Redémarrer
docker compose --env-file .env.production -f compose.production.yaml up -d

# Tout reconstruire après un changement de code
docker compose --env-file .env.production -f compose.production.yaml up -d --build --wait

# Supprimer les images et volumes inutilisés
# (modifié) ATTENTION : --volumes supprime aussi les données PostgreSQL si les conteneurs sont arrêtés
docker system prune -a --volumes
```

## 14. Ressources

- [Docker Documentation](https://docs.docker.com/)
- [Docker Compose](https://docs.docker.com/compose/)
- [Traefik Documentation](https://doc.traefik.io/)
- [Let's Encrypt](https://letsencrypt.org/)
