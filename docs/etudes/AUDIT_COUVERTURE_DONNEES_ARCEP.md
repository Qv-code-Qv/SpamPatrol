# Audit de couverture des données ARCEP et des possibilités d’enrichissement

**Date de l’audit :** 11 décembre 2026  
**Périmètre :** dépôt présent dans l’espace de travail et sources institutionnelles consultées à cette date.  
**Nature :** audit documentaire et lecture du code ; aucune donnée externe n’a été importée et aucun test n’a été exécuté.

## 1. Résumé exécutif

SpamPatrol exploite aujourd’hui deux jeux ARCEP téléchargés localement : **MAJNUM** et **Identifiants de communications électroniques (CE)**. Un script manuel télécharge les CSV officiels, les valide, les conserve par empreinte et génère un index JSON. L’API utilise cet index pour la recherche unitaire et pour le résumé du Dashboard. L’interface montre la tranche, le code attributaire, le nom rapproché par code CE, la date d’attribution et le territoire. Elle montre aussi le total et des répartitions par code, territoire et année de date d’attribution.

L’index local examiné compte **20 931 ressources/tranches**, rapprochées avec **1 598 identifiants CE**. L’instantané est daté et activé au **19 octobre 2026**. La fiche du jeu ARCEP data.gouv.fr indique que les exports sont complets et mis à jour après les collèges de l’Autorité ; elle affichait une dernière mise à jour de la fiche au **11 décembre 2026**. Cette date de fiche n’est pas à elle seule une date de modification des octets de MAJNUM : la fraîcheur de chaque fichier et de l’instantané local doit être recontrôlée séparément. Aucun téléchargement ni comparaison binaire avec une nouvelle version n’a été fait pendant cet audit.

Deux lacunes fonctionnelles sont particulièrement nettes :

1. **Les catégories et règles d’usage ne figurent pas dans MAJNUM ni dans l’index.** Elles existent séparément dans le plan national de numérotation et dans plusieurs autres fichiers ARCEP. Leur ajout est techniquement possible, mais exige une source, une correspondance et une version réglementaire explicites.
2. **Le jeu local `prefixes.json` présente 17 entrées NPV sans provenance, licence ni date.** La liste courante publiée par l’ARCEP comprend 22 préfixes ; cinq préfixes de cette liste ne figurent pas dans ce fichier local : 02688, 02689, 05987, 05988 et 05989. Le rapprochement est une comparaison de listes, pas un contrôle du statut d’un appel.

Un autre écart documentaire doit être résolu : le cahier des charges indique encore que le Dashboard est statique et ne comporte aucun graphique ou indicateur calculé, alors que le code et `docs/ARCHITECTURE.md` décrivent le Dashboard dynamique présent. Le cahier des charges reste le document faisant autorité ; cette divergence doit être arbitrée avant de considérer les prochains indicateurs comme validés.

Les enrichissements présentant le meilleur rapport utilité/risque sont : rafraîchir et rendre plus visible la date de référence des sources déjà intégrées ; réconcilier la liste locale NPV avec les règles ARCEP actuelles après confirmation de sa provenance ; publier des explications pédagogiques et liens institutionnels DGCCRF/Légifrance et Cybermalveillance ; étudier, sans recherche externe à l’usage, un petit index local de coordonnées DILA si le besoin d’identification documentaire est confirmé. Aucun de ces éléments ne permet d’authentifier un appelant ni de noter la réputation d’un numéro.

## 2. Documents examinés et règles de référence

Le dossier contient `docs/cahier_des_charges.docx`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT_STATUS.md`, `docs/ROADMAP.md`, `docs/ARCEP.md` et quatre études dans `docs/etudes/`. Le cahier des charges confirme : indépendance vis-à-vis de l’ARCEP, priorité aux sources officielles, absence d’identification du titulaire privé, aucun historique de recherches dans les données ou journaux applicatifs, aucune fonctionnalité communautaire, aucun score ou classement de spam, et une architecture React / Express / JSON sans SQL.

Le cahier des charges rappelle également que les journaux d’infrastructure (Apache, proxy et hébergeur) doivent être vérifiés. Le code de l’application ne suffit pas à démontrer leur configuration de production.

### Divergence documentaire constatée

Le cahier des charges décrit le Dashboard comme « statique » et sans graphiques ou agrégats, alors que :

- le code actif appelle `GET /api/arcep/summary` et affiche total, répartitions par code, territoire et année ;
- `docs/ARCHITECTURE.md` et `docs/DEVELOPMENT_STATUS.md` décrivent ces fonctionnalités comme livrées ;
- le cahier des charges mentionne ailleurs les répartitions par code et les indicateurs comme possibilités graduelles.

Le rapport ne tranche pas cette contradiction et ne modifie aucun document existant. Une décision documentaire est nécessaire avant une nouvelle évolution : soit la fonctionnalité actuelle est réputée autorisée et le cahier doit être remis en cohérence ultérieurement, soit la portée autorisée doit être clarifiée avant tout ajout. Cette clarification est hors du présent audit.

## 3. État de l’intégration ARCEP

### 3.1 Jeux de données et fichiers actifs

| Jeu / fichier | Contenu et empreinte observés | Source, format et licence | Usage réel dans l’application |
|---|---|---|---|
| **MAJNUM** — `backend/src/data/arcep/raw/MAJNUM-6a785fffe98a612d7141eaa4f652f1befd4f7457a2fc69de510b12bb2325a166.csv` | 20 931 lignes ; colonnes `EZABPQM`, `Tranche_Debut`, `Tranche_Fin`, `Mnémo`, `Territoire`, `Date_Attribution`. L’empreinte enregistrée dans `metadata.json` est `6a785ff…2325a166`. | ARCEP, CSV complet ; séparateur `;`, encodage annoncé ANSI / interprété Windows-1252 ; Licence Ouverte / Open Licence affichée sur la fiche du jeu. Fiche : [Ressources en numérotation téléphonique](https://www.data.gouv.fr/datasets/ressources-en-numerotation-telephonique). | Toutes les six colonnes nécessaires sont lues par l’importeur. Les bornes, le code, le territoire, la date et la ressource sont copiés dans l’index. Le frontend affiche tranche, code, territoire, date et données de provenance ; la ressource `EZABPQM` est renvoyée par l’API mais pas présentée dans le résultat de recherche. |
| **Identifiants CE** — `backend/src/data/arcep/raw/identifiants_CE-e5644b3361d1142a4888121a879af309dd95ccf5cbec31aadbe92b90aa360988.csv` | 1 598 lignes ; champs observés : `IDENTITE_OPERATEUR`, `CODE_OPERATEUR`, `SIRET_ACTEUR`, `RCS_ACTEUR`, `ADRESSE_COMPLETE_ACTEUR`, `ATTRIB_RESS_NUM`, `DATE_DECLARATION_OPERATEUR`. Empreinte enregistrée `e5644b…aa360988`. | ARCEP, CSV complet ; séparateur `;`, encodage annoncé ANSI / Windows-1252 ; Licence Ouverte / Open Licence affichée sur la fiche. Fiche : [Identifiants de communications électroniques](https://www.data.gouv.fr/datasets/identifiants-de-communications-electroniques). Elle indique une mise à jour hebdomadaire. | Le backend ne lit que `CODE_OPERATEUR` et `IDENTITE_OPERATEUR`, pour établir une correspondance exacte avec `Mnémo`. SIRET, RCS, adresse et autres attributs ne sont ni exploités, ni renvoyés, ni affichés. L’entité CE n’est pas assimilée à un opérateur actuel ou à l’auteur de l’appel. |
| **Index traité** — `backend/src/data/arcep/processed/<génération>/index.json` | 20 931 objets ; `start`, `end`, `allocationCode`, `entityName`, `territory`, `allocationDate`, `resource`. La génération est composée des deux empreintes SHA-256 des fichiers sources. Taille du blob versionné : 3 641 926 octets. | Produit localement par `backend/scripts/arcepUpdate.js`, fichier JSON dérivé des CSV. | Lu localement par les routes ARCEP. `findArcepRange` recherche une tranche par bornes de même longueur. Aucun champ « spam », activité d’appel, client final, disponibilité ou catégorie réglementaire normalisée. |
| **Métadonnées** — `backend/src/data/arcep/metadata.json` | `generation`, `activatedAt`, `indexFile`, comptes, source, URL, licence, empreintes, taille, nombre de lignes, encodage, séparateur et limites. Publication source et activation locales sont datées du 19 octobre 2026. | Générées par le script d’import. Les champs reflètent les données obtenues au moment de cet import, pas nécessairement la version aujourd’hui publiée en ligne. | `/api/arcep/lookup/:numero` expose l’attribution et ses limites ; `/api/arcep/summary` renvoie la source, la date publiée, l’activation, la génération et les agrégats. |
| **Jeu local de préfixes** — `backend/src/data/prefixes.json` | 17 entrées sous `npv_officiels`, avec `prefixe`, `zone` et `nature`. Aucun producteur, URL source, date d’effet, date d’import ou licence n’est incorporé au fichier. | Source et conditions de réutilisation non identifiées dans le dépôt. Le libellé de la clé `npv_officiels` et les valeurs « vérifié » ne suffisent pas à établir l’origine. | La route locale `/api/prefixes/:numero` (et son alias `/api/prefix/:numero`) lit le fichier, prend le préfixe correspondant le plus long et le renvoie. `Search.js` le présente dans une carte séparée en indiquant que sa provenance externe n’est pas documentée. Il ne fait pas partie de l’index MAJNUM. |

### 3.2 Cheminement des données

```text
ARCEP Extranet : MAJNUM.csv + identifiants_CE.csv
        │ téléchargement manuel contrôlé par backend/scripts/arcepUpdate.js
        ▼
CSV bruts immuables par SHA-256 + index JSON versionné + metadata.json
        │
        ├── GET /api/arcep/lookup/:numero ── Search.js
        ├── GET /api/arcep/summary ───────── Dashboard.js
        └── GET /api/prefixes/:numero ────── Search.js
```

1. Le script `backend/scripts/arcepUpdate.js` télécharge directement les deux URL `extranet.arcep.fr` autorisées dans sa configuration. Il limite les redirections, les délais et la taille, vérifie le domaine, décode le CSV par `parseSemicolonCsv`, vérifie les colonnes attendues, construit l’index et calcule les empreintes. Pour dater les données, il lit aussi les pages HTML officielles et en extrait une date par recherche de texte ; cette extraction est distincte du CSV et peut casser si la mise en page change.
2. Les CSV bruts et index sont écrits sous des noms immuables par empreinte. `metadata.json` est ensuite remplacé de manière atomique et pointe vers la génération active. Le script s’arrête sans remplacer les fichiers actifs si les empreintes sont inchangées ; il peut alors actualiser les dates de publication lues sur les pages ARCEP.
3. Le backend charge l’index local et le met en cache par génération. Il normalise temporairement la saisie, cherche la tranche et ne crée pas de fichier d’historique.
4. Le client React utilise `frontend/src/services/api.js`. L’API de développement par défaut est `http://localhost:4000/api`, mais le serveur peut être remplacé par `REACT_APP_API_URL`; la configuration de déploiement n’est pas vérifiée ici. En déploiement, il faut confirmer que cette URL pointe vers l’API maîtrisée par le projet et non un service externe de recherche.
5. L’application utilise Helmet, CORS configuré, une limite de corps JSON et un journal Morgan qui ne journalise pas l’URL ni l’adresse IP. Comme les numéros sont placés dans le chemin GET, cette mesure protège le journal applicatif défini ici ; les journaux d’accès du frontal web, proxy, serveur web ou hébergeur ne sont pas audités.

### 3.3 Script, validation et traçabilité

Le parser gère les champs CSV entre guillemets, les séparateurs dans les champs, les accents Windows-1252 et les zéros en tête. L’importeur vérifie les colonnes requises, des bornes numériques de même longueur et leur ordre, les champs obligatoires, un code CE unique et l’absence de guillemets ou colonnes mal formés. Il trie les plages et le code de recherche fait une recherche binaire.

Les validations ne prouvent toutefois pas l’absence de chevauchements de plages, ni l’unicité des ressources MAJNUM ; elles ne valident pas le calendrier de la date au-delà de son format `JJ/MM/AAAA`. La correspondance avec CE est exacte et sans rapprochement approximatif. Ces limites ne démontrent pas qu’une anomalie est présente dans l’instantané courant : elles définissent ce que le script contrôle et ce qu’il ne contrôle pas.

Les anciennes sources brutes et index ne sont conservés que si elles ont été importées par le script ; le dépôt examiné contient une seule génération traitée. Il n’existe donc pas encore de série locale datée permettant de reconstruire les changements historiques. Les noms immuables futurs peuvent faciliter une comparaison, mais aucune table de changements, manifeste historique ou politique de conservation n’est actuellement présente.

La fiche data.gouv.fr décrit MAJNUM comme un export complet CSV mis à jour après les réunions du collège ARCEP ; Identifiants CE comme un export complet mis à jour chaque semaine. La date de publication du dépôt est au 19 octobre 2026. La fiche de la ressource ARCEP a été mise à jour le 11 décembre 2026 ; les dates de chaque fichier sont fournies séparément sur l’Extranet. Le contenu exact de l’export source actuel n’a pas été téléchargé ni comparé dans le cadre de cet audit ; la date locale ne doit pas être présentée comme une date de synchronisation.

## 4. Cartographie du cheminement jusqu’à l’interface

| Étape | Fichiers / fonctions | Résultat effectif |
|---|---|---|
| Téléchargement et import | `backend/scripts/arcepUpdate.js`, `backend/src/utils/arcepCsv.js` | Deux CSV ARCEP ; parsing et index compact ; métadonnées et empreintes. Déclenchement manuel par `npm run arcep:update`. |
| Conservation | `backend/src/data/arcep/raw/`, `processed/`, `metadata.json` | Instantané brut et index actif locaux, aucune base SQL. Une seule génération vérifiée dans ce dépôt. |
| Recherche ARCEP | `backend/src/routes/arcep.js`, `phoneNumber.js`, `findArcepRange()` | Normalisation française, lecture locale, tranche exacte et données CE jointes par code. Une absence signifie seulement qu’aucune tranche du snapshot ne correspond. |
| Recherche NPV locale | `backend/src/routes/prefix.js`, `prefixes.json` | Correspondance par début de numéro sur une petite liste séparée, sans source/date vérifiables. |
| Client | `frontend/src/services/api.js`, `frontend/src/views/Search.js` | Deux requêtes locales indépendantes ; affichage distinct des résultats ARCEP et du jeu local. L’interface précise que la provenance de ce dernier est inconnue. |
| Dashboard | `frontend/src/views/Dashboard.js` et `/api/arcep/summary` | Compte des lignes d’index et répartitions serveur par territoire, code CE et année de `Date_Attribution`, avec sous-groupes absents/invalides conservés et avertissements pédagogiques. L’année décrit les dates des ressources présentes, pas un total d’attributions historiques annuelles. |
| Tests présents (non exécutés) | `backend/test/arcep.test.js`, `backend/test/api.test.js`, `frontend/src/views/Search.test.js`, `frontend/src/views/Dashboard.test.js`, `frontend/src/services/api.test.js` | Les tests backend couvrent parsing CSV, exactitude du rapprochement CE, limites de tranche, intégrité/hash et comptes de snapshots, routes, absence des anciennes routes communautaires et confidentialité des journaux applicatifs. Les tests UI couvrent recherche et Dashboard ; les tests du client API couvrent les appels client. |

#### Point d’attention vérifiable sur les empreintes sous Windows

Les métadonnées conservent les tailles et empreintes du flux CSV d’origine. Les blobs Git ont les mêmes tailles que `metadata.json`, mais le checkout Windows de l’espace de travail utilise CRLF pour les deux CSV (`git ls-files --eol` indique `i/lf w/crlf attr/text=auto`). Les fichiers du checkout font donc 20 932 octets de plus pour MAJNUM et 1 599 octets de plus pour Identifiants CE que les tailles de provenance ; leurs empreintes brutes diffèrent des empreintes de `metadata.json`. Après suppression des seuls octets CR précédant LF, tailles et SHA-256 correspondent aux métadonnées. Le contenu logique est donc cohérent avec la normalisation de fin de ligne, mais le test `backend/test/arcep.test.js` qui calcule le hash sur les octets lus du checkout pourrait échouer dans cet environnement Windows. **Le test n’a pas été exécuté.** La politique Git de conservation des octets des CSV et la méthode de vérification des empreintes doivent être clarifiées avant de se fier à ce contrôle multi-plateforme.

## 5. Tableau de couverture des informations ARCEP

Les statuts distinguent présence, exploitation et présentation. « Disponible mais non intégré » ne signifie pas que l’information manque à l’ARCEP ; « non identifié » signifie qu’aucune donnée source pertinente n’a été repérée dans les jeux/documents étudiés.

| Information | Source officielle / disponibilité | Présente localement ? | Exploitée backend ? | Visible utilisateur ? | Statut et valeur potentielle |
|---|---|---:|---:|---:|---|
| Tranches début/fin et ressource `EZABPQM` | MAJNUM, export CSV complet | Oui | Oui ; bornes utilisées pour la recherche, ressource conservée | Tranche oui ; ressource non | **Déjà exploité** pour la recherche. Afficher la ressource exacte peut faciliter la lecture du référentiel sans ajouter de sens nouveau. |
| Code `Mnémo` / attributaire déclaré | MAJNUM | Oui | Oui | Oui | **Déjà exploité**. À maintenir comme code d’attribution, pas comme opérateur de l’abonné ou de l’appel. |
| Nom associé au code CE | Identifiants CE | Oui | Oui, correspondance exacte | Oui | **Déjà exploité**. Correspondance exacte totale dans l’instantané courant ; ne démontre ni contrôle du numéro par l’acteur ni identité de l’appelant. |
| Date d’effet d’attribution | MAJNUM `Date_Attribution` | Oui | Oui | Oui | **Déjà exploité**. C’est une date d’effet de ressource ; elle ne fournit pas un historique des changements. |
| Territoire déclaré pour la ressource | MAJNUM `Territoire` | Oui | Oui, agrégé et renvoyé en recherche | Oui | **Déjà exploité**. Pas la localisation de l’appelant ni de la personne appelée. |
| Date de publication source / activation locale / version | Pages source et metadata générées | Oui, pour snapshot actif | Oui, renvoyées dans l’API | Recherche montre publication/import ; Dashboard ne montre que publication | **Déjà exploité** mais présentation incomplète du Dashboard. Valeur élevée de rendre la fraîcheur et l’import lisibles, sans les confondre. |
| SIRET, RCS, adresse et autres attributs CE | Identifiants CE | Oui dans le CSV brut | Non ; seuls code et raison sociale sont lus | Non | **Présent mais non exploité**. L’ajouter à la réponse n’établirait toujours pas que cette entité contrôle un numéro ou a appelé ; ne pas exposer par défaut. |
| Catégorie officielle et règles par catégorie | Plan national de numérotation et décisions ARCEP | Non dans MAJNUM/index | Non | Non | **Disponible auprès de l’ARCEP mais non intégré**. Apport pédagogique utile si une table de correspondance versionnée est officiellement justifiée ; ne pas inférer depuis un préfixe incomplet. |
| Liste officielle NPV et règles correspondantes | Plan ARCEP, décision 2025-2215 applicable pour l’essentiel au 1er janvier 2026 | Partiellement : `prefixes.json` a 17 entrées sans provenance | Oui via le jeu local, pas via MAJNUM | Oui avec avertissement de provenance | **Disponible mais mal documenté/incomplet localement**. La page ARCEP listait 22 préfixes au 11 décembre 2026 ; 02688, 02689, 05987, 05988, 05989 manquent localement. Un NPV autorise certains usages automatisés ; ce n’est pas une preuve de démarchage ni de spam. |
| Plages gelées / abrogées et libération annoncée | ARCEP GELNUM, jeu publié séparément | Non | Non | Non | **Disponible auprès de l’ARCEP mais non intégré**. Valeur informative pour expliquer l’état administratif d’une ressource ; ne déduit pas la disponibilité actuelle ou une attribution certaine à partir d’une absence seule. |
| Préfixes de routage liés à la portabilité | ARCEP MAJPORTA et documents associés | Non | Non | Non | **Disponible auprès de l’ARCEP mais non intégré**, mais peu pertinent pour annoncer l’opérateur actuel : données de préfixe de routage ne remplacent pas une consultation opérationnelle des bases de portage et ne donnent pas l’identité de l’appelant. |
| Numéros courts et numéros à fonctionnalité banalisée | ARCEP MAJNFB et plan national | Non dans l’index; les courts ne sont pas le cas d’usage de recherche normalisé actuel | Non | Non | **Disponible auprès de l’ARCEP mais non intégré**. Potentiellement utile à un répertoire éducatif séparé, avec traitement spécifique des numéros courts et sans les mélanger aux tranches MAJNUM. |
| Autres fichiers d’identifiants de réseau / routage (MAJSDT, MAJRIO, MAJMNC, MAJR1R2, MAJCPSN, MAJCPSI) | Exports ARCEP séparés sur la fiche des ressources | Non | Non | Non | **Disponible auprès de l’ARCEP mais non intégré**. Leur utilité dépend du champ ; plusieurs ne sont pas des numéros téléphoniques d’abonné et ne doivent pas être chargés sans besoin explicite. |
| Ressources SVA, tarifs ou prix facturé à un appelant | Plan ARCEP, fichiers ou ressources SVA dédiés à identifier selon besoin | Pas de jeu tarifaire dans l’index | Non | Non | Tarifs non établis par MAJNUM ; **non identifié** dans les données actuellement utilisées. À traiter via une source tarifaire appropriée distincte si le besoin se confirme. |
| Historique des attributions et changements d’attributaire | Exports complets successifs et archives institutionnelles selon disponibilité | Une génération seulement dans le dépôt | Non comme série temporelle | Non | **Non présent localement ; disponible seulement si des versions officielles successives sont conservées**. Les dates d’attribution d’un instantané ne constituent pas une chronologie des transferts. |
| Disponibilité actuelle d’une ressource / statut de numéro individuel | Nécessiterait un état exhaustif et à jour des ressources attribuées, gelées, restituées et ouvertes, définitions incluses | Non | Non | Non | **Non identifié comme donnée suffisante dans les sources intégrées**. Une absence de MAJNUM ne signifie pas « libre ». |
| Opérateur actuel après portabilité, titulaire final, appels, usage réel, signalements ou réputation | Pas fourni par MAJNUM/CE ; information opérationnelle privée ou hors périmètre | Non | Non | Non | **Non identifié / non pertinent pour ce référentiel** et incompatible avec une inférence à partir des ressources ARCEP. Aucun score ou verdict ne doit en résulter. |

## 6. Informations ARCEP complémentaires et valeur d’intégration

La fiche du jeu [Ressources en numérotation téléphonique](https://www.data.gouv.fr/datasets/ressources-en-numerotation-telephonique) annonce dix fichiers CSV complets, en Licence Ouverte / Open Licence, dont MAJNUM, GELNUM, MAJPORTA, MAJNFB, MAJSDT, MAJRIO, MAJMNC, MAJR1R2 et listes de points sémaphores. Elle décrit des mises à jour après réunions du collège, et renvoie aux spécifications de fichiers sur l’Extranet ARCEP. La fiche [Identifiants CE](https://www.data.gouv.fr/datasets/identifiants-de-communications-electroniques) indique un export complet hebdomadaire et la même désignation de licence.

| Source ARCEP | Information nouvelle | Intégration faisable dans React/Express/JSON ? | Recommandation et limites |
|---|---|---|---|
| MAJNUM + CE actualisés | Tranches, attributaires, nom CE et dates plus proches du référentiel courant | Oui : le script existant les télécharge et publie localement | **P1 — À intégrer comme mise à jour de la donnée existante**, après contrôle officiel. Conserver les CSV d’origine, empreintes, dates source/import distinctes, compte rendu de validation et possibilité de retour à la génération antérieure. La recherche d’un utilisateur ne contacte pas l’ARCEP. |
| GELNUM | Ressources en état de gel et données relatives au gel | Oui en JSON séparé, avec import analogue ou génération contrôlée | **P2 — À étudier.** Citer les champs exacts et la signification officielle. Un numéro gelé n’est pas un indicateur de fraude ; l’état annoncé ne doit pas être transformé en « disponible ». |
| MAJNFB | Ressources courtes spécifiques | Oui, comme référentiel dédié plutôt que d’insérer dans l’index des numéros à dix chiffres | **P2 — À étudier** si la recherche de numéros courts devient un objectif explicite. Exiger source, règles de normalisation et affichage distinct. |
| Plan et liste NPV | Catégorie réglementaire de plages NPV et conditions d’usage | Oui, en table locale documentée ou contenu statique relié à la version du plan | **P1 — Corriger la provenance et la couverture de la liste locale.** Vérifier les 22 préfixes officiels, leur format et date d’effet. Ne pas traiter la catégorie comme une réputation. |
| MAJPORTA / MAJRIO | Préfixes techniques de routage ou identifiants associés à la portabilité | Techniquement oui, mais l’API actuelle ne résout pas la portabilité individuelle | **P3 — Lien explicatif seulement** en l’état. Risque de fausse présentation comme « opérateur actuel ». Ne pas proposer une consultation externe privée. |
| MAJSDT, MNC, R1R2, points sémaphores | Identifiants techniques/réseaux | Import faisable mais flux de recherche actuel non conçu pour eux | **Hors périmètre** sans question fonctionnelle concrète. Accroît la maintenance sans bénéfice utilisateur démontré. |
| Historique par snapshots | Différences de plages, affectataire et dates observées au fil des exports | Oui : snapshots existants sont immuables et versionnés par empreinte | **P2 — À étudier** avec politique de conservation, dates source fiables, détection des scissions/fusions et registre des comparaisons. Une différence entre exports signifie différence de référentiel publié, pas nécessairement un événement d’appel. |

### Catégories réglementaires

MAJNUM n’a pas de colonne normalisée de catégorie réglementaire. L’ARCEP publie les catégories et plages dans son [plan de numérotation](https://www.arcep.fr/la-regulation/grands-dossiers-thematiques-transverses/la-numerotation.html) et ses décisions. La page consultée, mise à jour le 14 septembre 2026, distingue notamment les numéros polyvalents, d’intérêt général, NPV, mobiles, M2M, SVA, numéros de plateformes, assistance et urgence. Les catégories évoluent avec les décisions.

Une future table d’annotation doit être produite à partir d’un texte ou d’un fichier officiel daté, documenter son intervalle d’application et préserver la règle qui a généré la catégorie. Elle doit afficher « catégorie réglementaire de la plage selon le plan, version/date » et jamais « catégorie de l’appel reçu ». Pour les usages opérationnels, les décisions et spécifications ARCEP restent la référence ; le site ne doit pas extrapoler depuis la seule longueur du numéro.

### Historique et traçabilité

Les fichiers ARCEP sont des exports complets, pas un flux de deltas historique. Le script actuel conserve les générations antérieures lorsqu’elles sont effectivement présentes/importées et crée un index par empreinte ; toutefois, le dépôt ne contient qu’une génération active et aucun catalogue d’anciennes versions. Une évolution historique réelle nécessitera des snapshots successifs authentifiés, la date de publication de chacun, une conservation maîtrisée et une comparaison qui traite correctement les tranches scindées, regroupées ou réattribuées. Une date `Date_Attribution` ne donne pas à elle seule les états antérieurs ou postérieurs.

## 7. Pilier DILA — coordonnées publiques vérifiables

La [Base de données locales de l’Annuaire de l’administration](https://www.data.gouv.fr/datasets/service-public-gouv-fr-annuaire-de-ladministration-base-de-donnees-locales) est diffusée par la DILA sous responsabilité du Premier ministre. La fiche consultée le 11 décembre 2026 indique plus de **86 000 guichets publics locaux**, leurs adresses, téléphones, sites, horaires et coordonnées géographiques, au format JSON. Elle annonce une réutilisation gratuite sous **Licence Ouverte v2.0**, avec attribution au producteur. La fiche affichait une dernière mise à jour le 11 décembre 2026. Des PDF documentent le schéma et l’API.

| Question | Évaluation |
|---|---|
| Apport précis | Vérifier qu’une coordonnée est publiée par un annuaire administratif et la rattacher à un service public et à son périmètre de compétence. Cela peut aider l’utilisateur à appeler lui-même un numéro officiellement publié. |
| Gratuité / droit | Le fichier local est librement téléchargeable, réutilisable sous LO 2.0 et le service API annoncé gratuit. Pour l’usage recommandé, préférer le fichier local ; l’API en temps réel n’est pas nécessaire et ne doit pas recevoir le numéro saisi. |
| Faisabilité | Import JSON et index local par numéro normalisé sont techniquement compatibles avec l’architecture actuelle. Cela reste une nouvelle source, un schéma à valider et un processus de correction/retrait à maintenir. |
| Correspondance fiable ? | Une égalité exacte avec une coordonnée publiée permet seulement d’indiquer que ce numéro figure dans l’annuaire DILA pour cette entité à la date du snapshot. Elle ne permet pas de confirmer que l’appel entrant provenait de ce service : le numéro affiché peut être usurpé. |
| Couverture / actualité | Couverture étendue aux services publics locaux listés, pas aux entreprises ou organismes absents. La fiche prévoit de prendre en compte les demandes ponctuelles de mise à jour publiées dans son forum, et exige de mentionner l’URL longue, le nom du fichier et sa date. La fiche était mise à jour le 11 décembre 2026 ; la cadence future de chaque ressource doit être vérifiée. |
| Proportionnalité | Ne stocker et afficher que les champs nécessaires au résultat (numéro public, nom/service, source, date et URL officielle). Contrôler les mentions de données personnelles et fournir une procédure de correction/retrait, comme l’exige le cahier. |

**Décision : à étudier, priorité P2.** Un prototype local restreint à la correspondance exacte d’un numéro de service public pourrait être utile et rester indépendant d’une requête externe. La DILA demande l’attribution « Service-Public.gouv.fr / DILA », l’URL longue de téléchargement, le nom du fichier et sa date, ainsi que la prise en compte des demandes ponctuelles de mise à jour dans le forum du jeu. Ne pas faire de « l’annuaire inversé » un outil d’identité de l’appelant, ni afficher des coordonnées en masse non nécessaires.

## 8. Pilier DGCCRF / Légifrance — cadre réglementaire

### Textes en vigueur à la date de l’audit

| Règle | Référence officielle | Publication / entrée en vigueur | Exceptions et limite de présentation |
|---|---|---|---|
| Consentement préalable à la prospection téléphonique commerciale auprès d’un consommateur | Article 13 de la [loi n° 2025-594 du 30 juin 2025](https://www.legifrance.gouv.fr/eli/loi/2025/6/30/ECOX2432287L/jo/article_13), qui modifie notamment l’article L. 223-1 du Code de la consommation ; [version en vigueur de L. 223-1](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051830285/2026-08-11) | Loi publiée au JORF le 1er juillet 2025. Les dispositions de démarchage de l’article 13 s’appliquent depuis le **11 août 2026**. | Consentement libre, spécifique, éclairé, univoque et révocable, donné par acte positif clair ; preuve à la charge du professionnel. Exceptions indiquées par la DGCCRF : sollicitation liée à l’exécution d’un contrat en cours et en rapport avec son objet ; prospection concernant la fourniture de journaux, périodiques ou magazines. Le démarchage est totalement interdit dans la rénovation énergétique, l’adaptation des logements à la perte d’autonomie et le CPF, sous réserve d’appels faisant suite à une demande explicite dans les conditions fixées par la DGCCRF. Le consentement ne peut excéder un an ; sa preuve est conservée au moins trois ans. Les règles générales de jours, horaires et fréquence s’appliquent aussi. Aucun de ces éléments ne donne un état du consentement ou de la conformité par numéro. |
| Modalités de recueil, conservation et retrait du consentement | [Décret n° 2026-662 du 23 juillet 2026](https://www.legifrance.gouv.fr/eli/decret/2026/7/23/2026-662/jo) ; règles d’application présentées par la [DGCCRF](https://www.economie.gouv.fr/dgccrf/les-fiches-pratiques/les-regles-du-demarchage-telephonique-simposant-aux-entreprises) | Publié au JORF le 24 juillet 2026 ; dispositions applicables le 11 août 2026 selon la DGCCRF. | Les règles restent liées au consommateur, au professionnel et à la sollicitation concrète. Ne pas en inférer une violation à partir d’un préfixe, d’une heure ou d’une recherche de numéro seule. |
| Plages / identifiants utilisables par les systèmes automatisés | Décision ARCEP n° 2022-1583, modifiée notamment par la [décision n° 2025-2215](https://www.arcep.fr/uploads/tx_gsavis/25-2215.pdf), et [plan de numérotation ARCEP](https://www.arcep.fr/mes-demarches-et-services/entreprises/fiches-pratiques/plan-numerotation-professionnels.html) | Restrictions concernant les systèmes automatisés entrées en application le 1er janvier 2023 ; modifications de la décision 2025-2215 pour l’essentiel le 1er janvier 2026. | Certaines plages NPV sont explicitement destinées aux systèmes automatisés. Les appels humains individualisés ne sont pas assimilés automatiquement à ces systèmes. Une restriction de ressource ne prouve pas l’intention ni le statut juridique d’un appel particulier. |
| Usurpation / authentification des numéros | Loi n° 2020-901 du 24 juillet 2020 et article L. 44 du Code des postes et des communications électroniques ; explications et mesures de 2026 sur la [page ARCEP consacrée à la numérotation](https://www.arcep.fr/la-regulation/grands-dossiers-thematiques-transverses/la-numerotation.html) | MAN généralisé progressivement depuis 2024 ; règles 2026 pour l’essentiel au 1er janvier 2026. | Vérification opérateur au moment de l’acheminement, non service de certification publique consultable par SpamPatrol. Une authentification du CLI ne certifie pas le contenu ou la légitimité commerciale de la conversation. |

Le texte législatif n’a pas de date de fin prévue dans les références consultées. La DGCCRF précise les deux cas de prospection autorisée sans le consentement préalable prévu par ce régime (contrat en cours lié à l’objet de la sollicitation ; fourniture de journaux, périodiques ou magazines), les secteurs d’interdiction totale concernés, ainsi que le traitement des appels faisant suite à une demande explicite d’information. Elle indique une validité du consentement d’un an au maximum, sa conservation probatoire durant au moins trois ans, les plages horaires (jours ouvrés, 10 h–13 h et 14 h–20 h), une limite de quatre sollicitations sur trente jours, et la possibilité d’un horaire spécifique convenu expressément. Ces règles dépendent du consommateur, du professionnel et de l’appel concret ; elles ne sont pas déductibles d’un numéro.

La DGCCRF invite à utiliser SignalConso pour certains démarchages abusifs. Les données anonymisées de SignalConso sur data.gouv.fr sont issues de signalements et ne fournissent pas un registre d’infractions par numéro ; les incorporer comme réputation ou statistiques produit est exclu par la charte.

**Décision : à utiliser comme lien documentaire et texte explicatif versionné, priorité P2.** Les lois et règlements sont les références primaires ; les fiches DGCCRF aident à vulgariser et peuvent évoluer. Conserver pour chaque fiche la date de revue et le lien vers la version en vigueur. Aucune API ou import de recherche par numéro n’est utile.

## 9. Pilier Cybermalveillance.gouv.fr — prévention et accompagnement

La fiche officielle [Spam téléphonique, que faire ?](https://www.cybermalveillance.gouv.fr/tous-nos-contenus/fiches-reflexes/spam-telephonique), publiée en 2020 et mise à jour le 11 août 2026, couvre les appels/SMS commerciaux indésirables et malveillants. Elle propose notamment prudence face aux appels manqués poussant à rappeler des numéros surtaxés, blocage sur l’appareil, conservation des preuves, signalement via 33700, recours à SignalConso pour le démarchage abusif et, selon les faits, plainte ou démarches auprès de la CNIL.

La fiche sur la [fraude au faux conseiller bancaire](https://www.cybermalveillance.gouv.fr/tous-nos-contenus/fiches-reflexes/fraude-faux-conseiller-bancaire) indique que l’escroc peut parfois usurper le numéro de la banque. Elle recommande de vérifier l’information en contactant la banque par ses propres moyens habituels, et rappelle qu’un conseiller bancaire ne demande jamais un code secret, un mot de passe ou la validation d’opérations. Cette ressource démontre pourquoi une correspondance d’annuaire ou un CLI affiché ne suffit pas à authentifier un interlocuteur.

Ces pages sont du contenu de prévention, pas des données structurées de numéros. Cybermalveillance.gouv.fr est un dispositif national de prévention et d’assistance aux victimes ; il ne faut pas le présenter comme une base de réputation de l’ANSSI. SpamPatrol peut fournir des liens vers ces pages et rédiger un résumé original. Pas de copie importante de texte, d’illustration ou de fichier tiers sans vérifier les conditions de réutilisation.

**Décision : utiliser uniquement comme liens de prévention et contenus éditoriaux originaux, priorité P2/P3.** Les contenus doivent être relus au moins lors d’une mise à jour annuelle ou d’un changement légal majeur. Ils n’entraînent aucun envoi de numéro au site tiers si l’utilisateur ouvre le lien séparément.

## 10. Contenus pédagogiques propres à SpamPatrol

Les contenus suivants relient les sources sans les fusionner. Ils peuvent être hébergés comme texte statique dans l’application et ne requièrent ni base SQL, ni service externe à la recherche.

| Contenu envisagé | Utilité / fondement | Précaution de formulation | Mise à jour |
|---|---|---|---|
| « Ce que MAJNUM indique » | Explique tranche, ressource, code, territoire et date à partir de MAJNUM et CE. | Dire « ressource attribuée à… dans la version du… » ; pas « cet opérateur vous a appelé ». | À chaque changement de définition ARCEP ou de schéma. |
| « Attributaire, opérateur et utilisateur final : trois notions différentes » | Clarifie MAJNUM, CE, portabilité et client final. | Un code attributaire ou un nom d’entité n’identifie pas un abonné ou l’auteur de l’appel. | Revue au changement des sources et du vocabulaire. |
| « NPV : plage permettant certains appels automatisés » | Présente le rôle réglementaire du NPV à partir de la page et de la décision ARCEP. | Ne pas assimiler NPV à spam ; ne pas déclarer qu’un appel respecte toutes les règles parce qu’il utilise ce préfixe. | Vérifier la décision et la liste ARCEP avant publication et régulièrement. |
| « Le numéro affiché peut être usurpé » | Relie les explications de l’ARCEP sur le MAN à la prévention Cybermalveillance. | Le MAN relève des opérateurs et n’expose aucun état d’authentification au site ; ne promettre aucune vérification du CLI. | Revoir en cas d’évolution ARCEP du MAN. |
| « Comment contrôler un appel prétendant venir d’un service public ou d’une banque » | Propose de raccrocher et de rappeler un numéro trouvé indépendamment sur un site/app officiel ou un annuaire public. | Une correspondance DILA signifie uniquement que la coordonnée est publiée ; le CLI de l’appel reçu peut être usurpé. | Revue des liens et sources périodique. |
| « Ce que la loi dit sur le démarchage » | Résume L. 223-1, consentement, exceptions et date d’entrée en vigueur du 11 août 2026 ; renvoie à DGCCRF/Légifrance. | Distinguer prospection commerciale, contrat en cours, catégories d’appel et autres règles. Pas de qualification automatique par numéro. | Revue à toute évolution légale et au minimum annuelle. |
| « Que faire après un appel suspect » | Oriente vers les fiches Cybermalveillance, 33700, SignalConso et les démarches adéquates. | Présenter les dispositifs comme recours/signalement, jamais comme source que SpamPatrol consulte ou agrège. | Vérifier les liens et étapes au fil de l’année. |
| « Comment lire la fraîcheur d’un résultat » | Affiche séparément publication source et import local, explique pourquoi une date ancienne mérite prudence. | La date d’activation locale n’est pas une synchronisation réussie si la source ne l’a pas été vérifiée. | Mise à jour après chaque import, vérification régulière des métadonnées. |

**Décision : à intégrer sous forme d’explications originales**, après alignement du cahier des charges avec les fonctionnalités existantes et relecture éditoriale. Les sources officielles doivent apparaître sous forme de liens et de dates de vérification ; les textes maison ne doivent pas paraître être une position officielle de l’ARCEP, de la DILA ou de la DGCCRF.

## 11. Synthèse des cinq piliers

| Pilier | Informations disponibles | Utilité | Source / conditions | Intégration envisageable | Priorité |
|---|---|---|---|---|---|
| **ARCEP** | Ressources/tranches, codes CE, dates, territoires ; autres jeux séparés (gel, portage, numéros courts, identifiants techniques) ; plan et catégories réglementaires | Socle de consultation et compréhension de la numérotation | Exports ouverts, CSV complets ; métadonnées de mise à jour à suivre ; les fiches data.gouv indiquent Licence Ouverte | Import local versionné ; compléter les explications et la couverture NPV ; n’ajouter d’autres jeux que pour un besoin précis | **P1** |
| **DILA** | Coordonnées de services publics, couverture locale importante et spécifications | Aider l’utilisateur à retrouver un contact publié officiellement | JSON téléchargeable ; LO v2.0 ; fiche mise à jour le 11 décembre 2026 | Index local exact et restreint, avec provenance, date, correction/retrait ; aucune API de consultation à l’usage | **P2 — à étudier** |
| **DGCCRF / Légifrance** | Règles de consentement et de sollicitation, exceptions, dispositions sur appels abusifs | Contexte légal et recours | Loi, Code et décret officiels ; textes accessibles et citables ; liens versionnés | Fiches maison statiques, référencées aux textes actuels, sans verdict individuel | **P2** |
| **Cybermalveillance** | Prévention, gestes de vérification, démarches après fraude/spam | Protection de l’utilisateur | Fiches gratuites en ligne, dont mises à jour en août/novembre 2026 ; pas de licence de données de réputation | Liens externes et résumés originaux maintenus dans le projet | **P2/P3** |
| **SpamPatrol** | Mise en relation des concepts, limites et sources | Rendre compréhensible l’information publique et éviter les conclusions abusives | Contenu éditorial du projet ; doit rester distinct des déclarations officielles | Pages pédagogiques statiques, glossaire, dates et références; pas de score, collecte ou signalement | **P1/P2** |

## 12. Autres sources publiques gratuites évaluées

| Source | Apport | Limites / décision |
|---|---|---|
| [Plan national de numérotation ARCEP](https://www.arcep.fr/la-regulation/grands-dossiers-thematiques-transverses/la-numerotation.html) et décisions de gestion | Catégories réglementaires, NPV, numéros d’intérêt général, règles d’usage et évolutions ; référence pour classifier les plages avec date/version. | **À utiliser comme source réglementaire et pédagogique**. Pas d’information de comportement, d’usage d’appel ou de fraude. Source évolutive à versionner. |
| [SignalConso anonymisé sur data.gouv.fr](https://www.data.gouv.fr/datasets/signalconso) | Catégories de réclamations anonymisées, licence ouverte. | **À écarter pour les données/indicateurs du produit** : données dérivées de signalements, absence de numéro appelant dans le jeu consulté, interdiction de la charte sur les statistiques issues de signalements. Peut être cité comme dispositif de recours, pas comme réputation. |
| [33700 / AF2M](https://www.33700.fr/) | Canal de transmission de spams SMS/appels aux opérateurs. | **À écarter comme source de recherche** : signalement actif et transmission de données, pas de fichier public complet vérifié. Peut être présenté comme démarche choisie par l’utilisateur. |
| Sirene / Annuaire des Entreprises (INSEE/DINUM) | Identifiants et caractéristiques administratives d’entreprises/établissements, téléchargement et API pour certaines utilisations. | Ne prouve aucun lien entre l’entreprise et le numéro affiché ; l’INSEE précise que les téléphones des personnes physiques ne sont pas diffusés par Sirene. **À écarter pour enrichir une recherche téléphonique**. |
| Bases de routage et portage des opérateurs | Données opérationnelles utilisées au cours de l’acheminement. | Accès dédié aux opérateurs et absent des sources publiques de SpamPatrol. **Hors périmètre**. |

## 13. Compatibilité, sécurité et limites de l’architecture

L’architecture locale convient à des exports institutionnels légers et à des textes pédagogiques statiques. La route de recherche n’effectue aucune requête ARCEP, DILA, DGCCRF ou Cybermalveillance à partir du numéro recherché. Une future importation DILA ou GELNUM pourrait suivre un modèle proche du script existant, mais exigerait un schéma strict, une limite de taille adaptée, une validation des champs, détection des doublons, empreintes, dates séparées, tests de correction et retour à l’instantané précédent.

Avant toute mise en production, vérifier aussi les journaux et caches du serveur frontal, du proxy et de l’hébergeur, car les chemins de requête contiennent le numéro. Le code Express exclut ces chemins de Morgan, mais le navigateur ou l’infrastructure peuvent avoir d’autres traces. Il faut également valider la valeur de `REACT_APP_API_URL` dans chaque environnement publié. Cet audit n’a pas inspecté les réglages de serveur externes au dépôt.

La limite centrale est sémantique : données d’attribution, données d’annuaire, texte de loi et conseils de prévention répondent à quatre questions différentes. Leur rapprochement doit montrer exactement la source, la date et le lien, et ne jamais générer un score de dangerosité. Une fiche DILA n’authentifie pas l’appel affiché, une règle légale ne révèle pas le consentement, et un préfixe ARCEP ne donne pas l’usage réel du numéro.

## 14. Lacunes réelles et recommandations priorisées

| Priorité | Amélioration | Source | Valeur ajoutée | Difficulté | Coût | Compatibilité | Décision |
|---|---|---|---|---|---|---|---|
| **P1** | Recontrôler les snapshots locaux par rapport aux fichiers ARCEP actuels ; distinguer publication, date d’import et dernière vérification | MAJNUM + Identifiants CE | Évite de présenter l’instantané du 19/10/2026 comme actuel ; information déjà prévue par l’architecture | Faible à moyenne | Aucun coût de source | Oui, téléchargement local gratuit | **À intégrer** par mise à jour manuelle et métadonnées exactes, après revue des CSV. |
| **P1** | Documenter l’origine de `prefixes.json`, comparer toute la liste NPV au plan courant, corriger la lacune de cinq préfixes si la liste officielle confirme le périmètre | Décision / plan ARCEP | Corrige une source locale actuellement sans provenance et apparemment incomplète | Faible | Aucun | Oui, en jeu statique local | **À intégrer après validation de source** ; éviter de propager une ancienne liste sans version. |
| **P1** | Aligner le cahier des charges sur le Dashboard actif ou clarifier la portée autorisée | Cahier, code, Architecture, Development Status | Évite les décisions de roadmap fondées sur une description contradictoire | Faible, mais demande décision documentaire | Aucun | Oui | **À arbitrer** avant de nouveaux indicateurs ; cette mission n’a pas modifié le cahier. |
| **P1** | Clarifier empreintes exactes et fins de ligne des CSV sous Windows | Git, `metadata.json`, `backend/test/arcep.test.js` | Rend la validation SHA reproductible sur les plateformes | Faible à moyenne | Aucun | Oui | **À étudier techniquement** ; éviter une conversion automatique des octets source ou normaliser la méthode de contrôle, avec test dédié lors d’une tâche de correction. |
| **P2** | Ajouter une annotation locale, documentée et datée des catégories réglementaires et NPV | Plan et décisions ARCEP | Améliore l’explication des usages réglementaires | Moyenne : versionnement du mapping et maintenance | Aucun | Oui, avec limites strictes | **À étudier / intégrer** uniquement avec mapping officiel, et sans déduire spam/conformité individuelle. |
| **P2** | Piloter un index local de contacts DILA exacts et limités | Annuaire DILA | Offre une voie de vérification indépendante d’un organisme public | Moyenne : 86 000 guichets, changements et demandes de correction | Aucun coût de licence annoncé | Oui sous LO v2.0, attribution et proportionnalité | **À étudier** après définition des champs conservés et du message anti-usurpation. |
| **P2** | Publier des explications du régime de démarchage avec liens versions en vigueur | DGCCRF, Légifrance | Donne un contexte légal utile sans données de réputation | Faible ; relecture juridique régulière | Aucun | Oui | **À intégrer comme contenu documentaire**, pas comme verdict sur un numéro. |
| **P2/P3** | Lier les fiches de prévention et démarches post-fraude | Cybermalveillance, 33700, SignalConso, CNIL | Conseils pratiques et recours officiels | Faible ; contrôle périodique des liens | Aucun | Oui si résumé original, pas d’import de signalements | **À intégrer par liens documentaires**. |
| **P3** | Étudier GELNUM ou MAJNFB dans un écran/référentiel clairement séparé | Fichiers ARCEP | Explique le gel ou certaines ressources courtes | Moyenne, traitement spécifique | Aucun | Probablement, sous licence affichée ; vérifier schéma et définitions | **À étudier seulement si besoin utilisateur confirmé.** |
| **Hors périmètre** | Interroger opérateurs, APNF ou GIE EGP pour statut individuel, importer signalements, établir score réputation | Données opérateur / signalements | Aucun apport compatible pour une consultation unitaire pédagogique | Élevée / accès non public | Potentiellement payant ou contractuel | Non | **À écarter.** |

### Évolution progressive réaliste

1. **Assainir le socle documentaire et la fraîcheur** : résoudre l’incohérence cahier/Dashboard dans une décision séparée ; confirmer les dates et versions source de l’instantané actif ; suivre une procédure manuelle d’import et afficher les dates sans les confondre.
2. **Rendre les NPV vérifiables** : consigner dans la source locale l’URL ARCEP, la décision/édition, la date d’effet et les dates de vérification ; comparer à la liste officielle publiée et distinguer un préfixe autorisé à l’automatisation d’un signal de spam.
3. **Ajouter la pédagogie statique** : pages ou encarts originaux sur attribution, portabilité, spoofing/MAN, opt-in 2026, annuaire public et démarches, avec liens officiels et date de revue.
4. **Évaluer un petit pilote DILA** : seulement si l’aide au rappel de contacts publics est jugée utile ; téléchargement versionné, stockage du strict nécessaire, index local, procédure de correction/retrait et formulation indiquant explicitement que le CLI reçu n’est pas authentifié.
5. **N’ajouter d’autres CSV ARCEP qu’à partir d’un cas d’usage démontré** : GELNUM ou MAJNFB en priorité potentielle ; exclure les référentiels techniques sans rapport avec une question utilisateur. Conserver l’architecture React/Express/JSON et éviter toute requête externe contenant le numéro saisi.

## 15. Sources officielles consultées

Toutes les pages ci-dessous ont été consultées le 11 décembre 2026. La date de consultation est distincte de la date de publication ou de mise à jour affichée par la source.

### ARCEP / numérotation

- [Ressources en numérotation téléphonique — data.gouv.fr](https://www.data.gouv.fr/datasets/ressources-en-numerotation-telephonique) — producteur ARCEP ; CSV complets, Licence Ouverte / Open Licence ; fiche mise à jour le 11 décembre 2026, qui indique les mises à jour après les réunions du collège et liste MAJNUM, GELNUM, MAJPORTA, MAJNFB et autres.
- [Identifiants de communications électroniques — data.gouv.fr](https://www.data.gouv.fr/datasets/identifiants-de-communications-electroniques) — producteur ARCEP ; export CSV complet, Licence Ouverte / Open Licence ; mise à jour hebdomadaire selon la fiche.
- [La numérotation — ARCEP](https://www.arcep.fr/la-regulation/grands-dossiers-thematiques-transverses/la-numerotation.html) — page indiquée mise à jour le 14 septembre 2026 ; liste des catégories et NPV.
- [Plan de numérotation pour les professionnels — ARCEP](https://www.arcep.fr/mes-demarches-et-services/entreprises/fiches-pratiques/plan-numerotation-professionnels.html) — règles d’usage des identifiants par les systèmes automatisés.
- [Décision n° 2025-2215 — ARCEP](https://www.arcep.fr/uploads/tx_gsavis/25-2215.pdf) — modification du plan national de numérotation, version applicable pour l’essentiel au 1er janvier 2026.
- [Spécification des exports de numérotation](https://extranet.arcep.fr/uploads/spec_export_num_arcep.pdf) et [spécification Identifiants CE](https://extranet.arcep.fr/uploads/spec_fichier_identifiants_CE.pdf) — documents ARCEP référencés dans `docs/ARCEP.md` ; non téléchargés séparément pendant cette mission.

### DILA

- [Service-public.gouv.fr — Annuaire de l’administration — Base de données locales](https://www.data.gouv.fr/datasets/service-public-gouv-fr-annuaire-de-ladministration-base-de-donnees-locales) — producteur Premier ministre/DILA ; JSON, licence ouverte v2.0 ; fiche affichant une mise à jour le 11 décembre 2026.
- [API Annuaire de l’administration et des services publics — data.gouv.fr](https://www.data.gouv.fr/dataservices/api-annuaire-de-ladministration-et-des-services-publics) — accès annoncé libre et gratuit ; documentation du service et conditions des jeux associés.

### DGCCRF / Légifrance

- [Loi n° 2025-594 du 30 juin 2025, article 13](https://www.legifrance.gouv.fr/eli/loi/2025/6/30/ECOX2432287L/jo/article_13) — JORF du 1er juillet 2025 ; dispositions de démarchage applicables au 11 août 2026.
- [Article L. 223-1 du Code de la consommation, version au 11 août 2026](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051830285/2026-08-11) — consentement préalable et exception relative au contrat en cours.
- [Décret n° 2026-662 du 23 juillet 2026](https://www.legifrance.gouv.fr/eli/decret/2026/7/23/2026-662/jo) — modalités de recueil, conservation et retrait du consentement.
- [Règles du démarchage téléphonique pour les entreprises — DGCCRF](https://www.economie.gouv.fr/dgccrf/les-fiches-pratiques/les-regles-du-demarchage-telephonique-simposant-aux-entreprises), 27 juillet 2026.
- [Le démarchage téléphonique désormais interdit sans consentement — DGCCRF](https://www.economie.gouv.fr/dgccrf/actualites-dgccrf/le-demarchage-telephonique-desormais-interdit-si-vous-ny-avez-pas-consenti), 5 août 2026.

### Cybermalveillance et dispositifs de recours

- [Spam téléphonique : que faire ? — Cybermalveillance.gouv.fr](https://www.cybermalveillance.gouv.fr/tous-nos-contenus/fiches-reflexes/spam-telephonique), publiée le 28 mai 2020, mise à jour le 11 août 2026.
- [Fraude au faux conseiller bancaire — Cybermalveillance.gouv.fr](https://www.cybermalveillance.gouv.fr/tous-nos-contenus/fiches-reflexes/fraude-faux-conseiller-bancaire) — prévention, vérification indépendante et recours.
- [SignalConso anonymisé — data.gouv.fr](https://www.data.gouv.fr/datasets/signalconso) — données sous Licence Ouverte, issues de signalements ; incompatibles comme statistique/reputation produit.
- [Formulaire 33700](https://s.33700.fr/) — dispositif de transmission de signalements aux opérateurs ; pas un flux ouvert de numéros.

## 16. Limites de l’audit et vérifications à reprendre

- Aucun CSV public nouveau n’a été téléchargé. Les différences entre le snapshot du dépôt et l’export ARCEP de décembre ne sont donc pas quantifiées.
- Les dates de mise à jour des fichiers data.gouv.fr peuvent être différentes de la dernière publication de l’Extranet ; le script existant relève la date publiée sur la page source et non un historique d’événements complet.
- La version de la Licence Ouverte doit être vérifiée sur chaque fiche/ressource utilisée. Le dépôt et le script indiquent parfois « v2.0 », tandis que les fiches data.gouv.fr consultées affichent souvent seulement « Licence Ouverte / Open Licence ». La réutilisation du fichier est affichée comme ouverte, mais la version ne doit pas être surinterprétée sans référence explicite.
- Les données DILA sont largement couvertes mais leur actualisation, les corrections et éventuelles coordonnées personnelles exigent une vérification opérationnelle avant import.
- Les réglages de journaux du serveur web, du reverse proxy, de l’hébergeur et le `REACT_APP_API_URL` de production ne sont pas observables dans le dépôt audité.
- Les tests présents ont été inventoriés et lus par leurs objectifs, mais **non exécutés**. Le risque SHA/fins de ligne est déduit des empreintes, tailles et attributs Git observés et doit être confirmé dans une tâche de validation/correction distincte.
- Le cahier des charges est la référence déclarée, mais son contenu sur le Dashboard diverge de l’application et de deux documents techniques ; le présent rapport ne choisit pas à la place du propriétaire du projet.

### Conclusion

SpamPatrol exploite correctement le socle de base MAJNUM et CE pour décrire des ressources d’attribution et calculer des répartitions de l’instantané local. Les lacunes sont moins un manque de données de réputation qu’un manque de catégories réglementaires versionnées, d’actualisation visible, d’historique multi-snapshots et de provenance de la liste locale NPV. DILA offre la possibilité crédible d’un répertoire local de contacts publics, sous réserve d’un usage limité et d’un message clair sur l’usurpation. DGCCRF/Légifrance et Cybermalveillance sont surtout des sources à citer pour des fiches pédagogiques, pas à importer comme données.

Les cinq piliers peuvent donc fonctionner ensemble comme **sources indépendantes et explicitement étiquetées** : ARCEP pour l’attribution et les règles de numérotation ; DILA pour une coordonnée publique publiée ; DGCCRF/Légifrance pour le droit ; Cybermalveillance pour les conseils ; SpamPatrol pour expliquer ces limites avec ses propres mots. Aucun croisement ne permet de certifier l’identité réelle de l’appelant ou la dangerosité de son numéro.
