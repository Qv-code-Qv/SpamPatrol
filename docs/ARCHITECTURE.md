# Architecture actuelle et cible de SpamPatrol

## Orientation de référence

SpamPatrol est un outil indépendant d’information, d’observation et de compréhension de la numérotation téléphonique française. Il privilégie les données officielles de l’ARCEP, notamment MAJNUM, et vise une maintenance simple par une seule personne. Le cahier des charges de référence est `cahier_des_charges.docx`; le PDF conservé est une archive historique.

Le Dashboard actif consulte `GET /api/arcep/summary`. Il affiche le total des enregistrements de ressources/tranches et des répartitions responsive en barres par territoire MAJNUM, code d’attribution et année de date d’attribution. Pour le code, les dix groupes les plus nombreux sont visibles d’emblée; les autres restent consultables sans être fusionnés. Le graphique par année décrit les ressources présentes dans les données courantes selon leur date d’attribution; il ne compte pas toutes les attributions réalisées chaque année et ne constitue pas un historique. Aucun endpoint de statistique de consultation ou d’activité communautaire n’est implémenté. La page de recherche consulte séparément MAJNUM et le jeu local de préfixes.

Les fonctionnalités communautaires ont été retirées du code actif et ne font pas partie de la cible. Les statistiques de consultation restent facultatives et futures; elles sont distinctes des données officielles et ne peuvent être conçues qu’après validation des règles de confidentialité du cahier des charges.

## Stack et flux présents

- **Frontend** : React, React Router et React-Bootstrap avec le template Light Bootstrap Dashboard React.
- **Backend** : JavaScript, Node.js et Express avec une API REST.
- **Données** : fichiers JSON locaux; aucun stockage SQL n’est prévu pour le périmètre actuel.
- **Client API** : `frontend/src/services/api.js`, configuré par `REACT_APP_API_URL` (par défaut `http://localhost:4000/api`).
- **Sécurité serveur** : Helmet, limite JSON de 16 Ko, CORS configuré et journal Morgan qui exclut volontairement l’URL et l’adresse IP.
- **Graphiques territorial, par code et par année** : barres Bootstrap construites depuis les agrégats compacts de l’API; aucune dépendance graphique supplémentaire n’est utilisée.

Les routes actuelles comprennent `GET /api/arcep/lookup/:numero`, `GET /api/arcep/summary`, les recherches du jeu local `/api/prefix/:numero` et `/api/prefixes/:numero`, ainsi que `/api/health`. Les recherches valident et normalisent temporairement la saisie. La réponse ARCEP fournit la valeur normalisée au client, la tranche trouvée ou l’absence de correspondance, l’attributaire déclaré, le territoire, la date d’attribution, la source et les dates disponibles.

La route de synthèse compte les objets de l’index traité et vérifie l’égalité avec `counts.allocations` et `sources.MAJNUM.rows`. Elle retourne uniquement le résumé, les métadonnées utiles et les agrégats; l’index complet n’est pas transmis au navigateur. `territoryDistribution` regroupe par valeur exacte de `territory`; `allocationCodeDistribution` regroupe par valeur exacte de `allocationCode`; `allocationYearDistribution` extrait l’année calendaire de `allocationDate`, issue de `Date_Attribution`. Les agrégats calculent les parts sur le total, vérifient la somme des effectifs et conservent les groupes distincts. Pour les codes, les valeurs absentes, vides et non textuelles sont comptées séparément; les codes textuels inconnus sont conservés tels quels. Pour les dates, l’année est triée chronologiquement et les valeurs absentes, vides ou invalides restent dans des groupes distincts. Les parts du graphique annuel portent sur l’ensemble des ressources du jeu courant, y compris celles dont la date est absente ou invalide. L’endpoint renvoie une indisponibilité si les comptes du résumé principal ne concordent pas.

Le traitement de recherche ne crée aucun fichier ni historique. Les métadonnées officielles et l’index sont lus depuis `backend/src/data/arcep`. Le jeu local `backend/src/data/prefixes.json` est lu séparément et sa provenance externe n’est pas documentée dans ce fichier.

## Sources et structure locales

L’instantané actif contient MAJNUM et Identifiants CE. Le traitement transforme chaque ligne MAJNUM en un enregistrement comprenant `start`, `end`, `allocationCode`, `entityName`, `territory`, `allocationDate` et `resource`. `allocationCode` reprend la valeur `Mnémo` de MAJNUM après suppression des espaces périphériques; cette valeur identifie l’attributaire dans le référentiel. Le rapprochement avec `CODE_OPERATEUR` d’Identifiants CE est une égalité exacte. `allocationDate` reprend `Date_Attribution` au format `JJ/MM/AAAA`. Le Dashboard affiche le code brut et ne le présente pas comme l’opérateur actuel. Les champs bruts de MAJNUM ne comprennent pas de catégorie réglementaire normalisée, d’état de disponibilité, d’usage observé ou de mesure d’appels.

`metadata.json` décrit la génération, les sources, leurs empreintes, tailles, comptes de lignes, dates de publication, licence et limites. `activatedAt` indique l’activation locale de la génération; ce n’est ni la date de dernière vérification de la source ni une preuve de synchronisation en ligne. Une comparaison à la source actuelle nécessite un contrôle distinct.

Une seule génération traitée est présente actuellement dans le dépôt. Les empreintes permettent d’identifier les fichiers locaux, mais l’instantané unique ne permet pas une analyse d’évolution historique.

## Import ARCEP manuel

`npm run arcep:update` est l’unique déclencheur du téléchargement et de l’import; le démarrage du serveur et les routes ne contactent pas l’ARCEP. Le script CLI délègue au moteur testable `runArcepUpdate`, dont le module peut être importé sans requête réseau. Les tests injectent transport et système de fichiers et utilisent des répertoires temporaires.

Chaque source CSV est limitée en taille et délai, téléchargée en HTTPS depuis l’hôte autorisé, parsée, validée et identifiée par SHA-256. Les lignes sont contrôlées pour les champs requis, la validité calendaire, les doublons CE, les bornes, le tri et les chevauchements de plages. Le nombre de lignes est comparé aux objets construits. La génération active est validée avant comparaison; les volumes, correspondances CE et distributions par territoire, code et année servent à exposer les écarts. Toute nouvelle génération face à un snapshot actif requiert une confirmation CLI liée aux deux empreintes exactes, et donc à la version examinée. Ce garde-fou ne prouve pas l’exhaustivité d’une source.

Les CSV et index candidats sont vérifiés dans des fichiers temporaires uniques, puis publiés par liens sans écraser les chemins versionnés. Un fichier versionné préexistant est réutilisé seulement après comparaison octet pour octet et validation; un fichier corrompu bloque l’import. Un verrou exclut les imports simultanés. Les métadonnées sont préparées et vérifiées en dernier, puis `metadata.json` est remplacé par renommage; si cette étape échoue, l’ancienne génération reste le pointeur actif. Des artefacts immuables éventuellement publiés avant l’échec peuvent rester orphelins. Les temporaires reconnus sont nettoyés sous verrou; un verrou laissé par un arrêt brutal demande un contrôle manuel avant suppression.

La date éventuelle extraite d’une page de provenance est une information de cette page, pas un marqueur vérifié des octets CSV. Les téléchargements CSV sont comparés par contenu; aucun ETag, Last-Modified, horodatage de dernière récupération ou planificateur n’est présent. Une page de provenance inaccessible n’empêche pas l’intégration des CSV et peut laisser la date vide pour une nouvelle génération. Le support pratique des liens/renommages dépend du système de fichiers et doit être vérifié pour tout déploiement différent du poste Windows testé.

## Architecture cible du Dashboard

Le total des enregistrements et les répartitions par territoire, code d’attribution et année de date d’attribution sont implémentés dans l’API et le Dashboard. Cette dernière répartition classe les ressources présentes selon leur date enregistrée; elle ne mesure ni le total des attributions effectuées chaque année ni une évolution historique. L’historique nécessite plusieurs instantanés datés et comparables.

Pour tout nouvel indicateur, définir l’unité, le périmètre, la méthode, la source et les limites. Le backend agrège les données et retourne un objet compact plutôt que de transmettre tout l’index MAJNUM au navigateur. Les agrégations doivent rester déterministes et couvertes par des tests portant sur les unités et les cas limites.

Les répartitions par catégories officielles nécessitent une classification documentée et versionnée qui ne figure pas dans MAJNUM. Les analyses historiques nécessitent plusieurs instantanés datés et comparables. Les ressources gelées, les informations de portabilité et les numéros courts nécessitent l’étude et l’intégration contrôlée de sources officielles complémentaires.

## Exigences pédagogiques et de présentation

Chaque indicateur ou graphique doit avoir un titre, une explication accessible, une méthode de calcul reproductible, une unité, une source, une date de référence et des limites documentées. L’interface en présente les éléments utiles sous forme concise; les détails de calcul peuvent rester dans la documentation et les métadonnées. Lorsque cela aide le visiteur, elle renvoie vers une définition plus complète ou la recherche.

Les nombres de lignes MAJNUM ne doivent jamais être présentés comme des nombres d’abonnés, de personnes, de lignes actives ou d’appels. Le territoire décrit la ressource et ne localise pas un appelant. Un attributaire déclaré ne prouve pas l’opérateur actuel après portabilité. Une date d’attribution ne remplace pas un historique de versions. Une absence dans MAJNUM ne prouve pas qu’une ressource est disponible.

Tous les graphiques présents et futurs du Dashboard doivent respecter une disposition compacte et responsive. Sur grand écran, privilégier leur présentation côte à côte lorsque l’espace disponible le permet sans nuire à la lisibilité; adapter automatiquement la grille aux tablettes et afficher une seule colonne sur mobile. Limiter la hauteur des graphiques et les espacements tout en gardant les titres, libellés et valeurs essentiels lisibles. Pour les informations secondaires volumineuses, privilégier une liste repliable. À chaque ajout de visualisation, éviter d’allonger excessivement le Dashboard.

Préserver le template, la navigation, les couleurs, la disposition et le responsive. Ne pas ajouter de dépendance graphique sans nécessité démontrée.

## Statistiques de consultation futures

Ces métriques seraient des mesures d’usage de SpamPatrol, jamais des statistiques de l’ARCEP. Aucun compteur, stockage ou endpoint n’existe. Toute proposition reste bloquée jusqu’à validation explicite des critères d’éligibilité, exclusions, périodes, seuils, agrégats de repli et protections contre les faibles volumes ou les recoupements.

Si elles sont autorisées, elles ne devront pas conserver le numéro recherché, sa forme normalisée, un hash, un événement individuel, une URL de recherche, une adresse IP, un identifiant de visiteur ou de session. Les recherches invalides, sans correspondance MAJNUM, locales uniquement ou en erreur seront exclues. La conception ne devra pas confondre une tranche attribuée avec un numéro utilisé ou un titulaire. Un fichier JSON distinct ne pourra stocker que des agrégats déjà validés; les écritures devront être sérialisées et sûres. Les limites de concurrence, sauvegarde et perte de compteurs devront être établies avant implémentation.

## Limites d’architecture

- Les fichiers JSON sont adaptés au périmètre simple actuel, mais n’apportent pas de transactions multi-processus ni de stockage distribué.
- L’index local peut être daté ou incomplet; son empreinte ne prouve pas qu’il correspond à la dernière version en ligne.
- Les fichiers réglementaires décrivent des droits d’utilisation, pas l’usage réel ni l’identité de l’utilisateur final.
- Les journaux du serveur applicatif ne couvrent pas nécessairement les journaux d’Apache, d’un proxy ou de l’hébergeur; la configuration de déploiement doit être vérifiée séparément.
- L’IA reste une idée facultative, hors du périmètre immédiat, et ne peut inventer des attributions ou qualifier un numéro de fraude.
- Aucune base SQL ne sera ajoutée sans besoin démontré et compatible avec la maintenance du projet.
