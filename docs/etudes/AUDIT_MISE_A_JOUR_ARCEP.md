# Audit du mécanisme de mise à jour des données ARCEP

**Date :** 11 décembre 2026  
**Périmètre :** code, données et documentation présents dans le dépôt local SpamPatrol.  
**Nature :** audit en lecture seule. Aucun téléchargement, appel HTTP à l’ARCEP, import réel, test automatisé ni changement de données n’a été effectué.

## 1. Synthèse

Le dépôt contient un mécanisme d’import complet, mais **il est manuel et n’est pas déclenché par l’application**. Depuis la racine du dépôt, il faut exécuter `npm run arcep:update`. Ce script télécharge les deux CSV complets depuis des URL fixes de l’Extranet ARCEP, les parse et les valide, calcule leurs SHA-256, construit un index versionné, puis publie `metadata.json` comme pointeur de la génération active.

Il n’existe dans le dépôt ni vérification périodique au démarrage ou par route API, ni tâche planifiée Windows, cron, pipeline backend ou mécanisme de notification de nouvelle version. **La cause certaine pour laquelle le snapshot reste daté du 19 octobre 2026 est donc l’absence de déclenchement automatique : le seul mécanisme trouvé attend une exécution explicite.** Une évolution de la fiche descriptive ARCEP ne lance pas ce script.

Une fois lancé, le script détecte le changement de contenu par comparaison des empreintes SHA-256 calculées après téléchargement. Il ne se fonde pas sur ETag ou Last-Modified. La date extraite d’une page HTML distincte est enregistrée comme `publishedDate`; elle ne prouve pas à elle seule une modification du CSV. Le dépôt ne permet pas de confirmer que la date mentionnée dans la fiche et celle du fichier téléchargeable désignent le même événement.

Le code est compatible en principe avec Windows et le runtime local constaté, mais **la connectivité réelle vers l’Extranet n’a pas été testée**. Le diagnostic ne permet donc pas d’attribuer un éventuel échec à un pare-feu, un proxy, un certificat, une URL qui aurait changé ou une erreur distante. Aucun accès de production ni planificateur hors dépôt n’a été inspecté.

Le mécanisme protège généralement l’ancienne génération en écrivant les données nouvelles sous des noms versionnés et en publiant les métadonnées en dernier. Une faiblesse doit toutefois être traitée avant de considérer l’import comme entièrement sûr : les fichiers versionnés sont écrits directement à leur destination finale, et une erreur `EEXIST` est silencieusement assimilée à un fichier valide sans vérifier son contenu. Un fichier incomplet laissé par une interruption pourrait ainsi être réutilisé puis référencé par les nouvelles métadonnées.

## 2. Fichiers et fonctions examinés

- `backend/scripts/arcepUpdate.js` : URL, téléchargements, date lue dans les pages, limites HTTP, empreintes, versionnement, écritures des fichiers et publication des métadonnées.
- `backend/src/utils/arcepCsv.js` : décodage/parsing CSV, validation des lignes et construction de l’index.
- `backend/src/routes/arcep.js` : chargement local de l’index et des métadonnées, réponse de synthèse et recherche.
- `backend/src/app.js`, `backend/src/server.js`, `backend/src/utils/getDataPath.js` : routes, configuration de l’application et résolution locale des données.
- `backend/src/data/arcep/metadata.json`, CSV bruts et index traité : génération et snapshot actuellement actifs.
- `backend/package.json`, le `package.json` racine, `README.md`, `docs/ARCEP.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT_STATUS.md`, ainsi que les configurations de déploiement repérées.
- `backend/test/arcep.test.js` et `backend/test/api.test.js` : couverture existante du parseur, des données locales et des routes.

L’état Git initial montrait déjà `docs/etudes/AUDIT_COUVERTURE_DONNEES_ARCEP.md` comme fichier non suivi. Il a été laissé intact. Le présent rapport est le seul fichier créé pour cet audit.

## 3. Fonctionnement réellement présent

### Déclenchement et sources

Le script est exposé par `npm run arcep:update` à la racine, qui délègue à `backend/scripts/arcepUpdate.js`; le package backend l’expose aussi directement. Il n’est pas appelé par `server.js`, `app.js`, les routes ARCEP ou le démarrage du frontend. La route `GET /api/arcep/summary` lit les fichiers locaux et ne contrôle pas l’Extranet.

Les URL de CSV sont codées dans le script :

- `https://extranet.arcep.fr/uploads/MAJNUM.csv`
- `https://extranet.arcep.fr/uploads/identifiants_CE.csv`

Deux pages de l’Extranet sont également interrogées pour extraire une date près d’un intitulé connu. Les CSV et les pages sont demandés en parallèle. Aucune URL, aucun proxy ni aucun chemin de données ne provient d’une variable d’environnement. Les fichiers `.env` présents n’ont pas été lus; le script d’import ne consulte pas `process.env`.

### Étapes exécutées par le script lorsqu’il est lancé

1. Télécharge les deux CSV complets avec `fetch`, limite chaque réponse à 30 secondes et impose une taille maximale de 8 Mio pour MAJNUM et de 2 Mio pour Identifiants CE.
2. Suit au plus quatre redirections pour les téléchargements, en refusant tout protocole autre que HTTPS et tout hôte autre que `extranet.arcep.fr`.
3. Récupère aussi les pages de provenance et cherche l’intitulé attendu puis une date dans les 700 caractères suivants. Une page inaccessible échoue l’exécution; si le marqueur ou la date n’est pas trouvé, la date retournée est `null`.
4. Décode le CSV comme Windows-1252, séparateur point-virgule; rejette les guillemets non fermés, colonnes incohérentes, en-têtes vides ou dupliqués et fichiers sans lignes de données.
5. Vérifie la présence de colonnes requises puis construit les tranches. La construction rejette les bornes numériques absentes ou mal formées, les codes attributaires absents, le territoire vide, les dates dont la forme n’est pas `JJ/MM/AAAA`, ainsi que les codes CE vides ou dupliqués.
6. Calcule un SHA-256 pour chaque CSV. La génération est la concaténation des deux empreintes.
7. Si la génération est identique à celle de `metadata.json`, ne remplace ni CSV ni index. Il peut seulement actualiser les dates et mentions d’attribution déjà extraites; il ne renseigne aucune date de dernière vérification.
8. Si la génération diffère, écrit des CSV bruts immuables sous `raw/`, un `index.json` sous `processed/<génération>/`, puis remplace `metadata.json` en dernier. Les routes continuent donc à pointer vers l’ancienne génération tant que le pointeur n’a pas été publié.

Le snapshot actif observé est la génération `6a785fff…-e5644b33…`, avec 20 931 lignes MAJNUM, 1 598 entrées Identifiants CE, `publishedDate` au 2026-10-19 et `activatedAt` au 2026-10-19T15:35:37.769Z.

## 4. Détection des nouvelles versions et dates

La détection du contenu repose sur le SHA-256 des octets téléchargés. Elle distingue effectivement deux fichiers dont les octets diffèrent, même si la date de la page ne change pas. En revanche :

- aucun en-tête `ETag` ou `Last-Modified` n’est demandé ou conservé;
- aucune requête conditionnelle (`If-None-Match` ou `If-Modified-Since`) n’est faite;
- le script télécharge donc les fichiers complets à chaque exécution, même si la génération est inchangée;
- l’extraction HTML ne prouve pas que la date trouvée est la date de modification des octets du CSV. Le marqueur et la recherche d’une date à proximité ne vérifient pas le libellé sémantique de cette date;
- `publishedDate` est donc une date rapportée par la page consultée, tandis que SHA-256 identifie le contenu récupéré et `activatedAt` date la création locale de la génération. Le dépôt ne stocke pas `checkedAt` ou `fetchedAt`.

La documentation locale `docs/ARCEP.md` relate qu’au contrôle du 24 novembre 2026 la fiche Extranet indiquait une modification au 23 novembre, tout en précisant que le CSV n’avait pas été comparé. L’étude locale `docs/etudes/AUDIT_COUVERTURE_DONNEES_ARCEP.md` rapporte une modification de la fiche au 11 décembre 2026 et souligne la même distinction. Ces constats documentaires antérieurs n’ont pas été revérifiés en ligne pour cet audit; ils n’établissent ni que les fichiers CSV ont changé ni que le snapshot actif est obsolète en contenu.

## 5. Environnement Windows local et production

Le chemin de stockage est construit à partir de l’emplacement du script (`backend/src/data/arcep`) et non du répertoire courant. Cela évite de dépendre d’un chemin Unix ou d’un lancement depuis un dossier particulier. Le poste exécutait Node.js v22.16.0; le README exige Node.js 18 ou plus, version qui fournit `fetch` global et `AbortSignal.timeout` utilisés par le script. Aucun moteur Node n’est déclaré dans `backend/package.json`.

Les écritures utilisent `node:fs/promises`, des chemins `node:path` et un fichier temporaire placé à côté de `metadata.json`, puis `fs.rename`. Aucune commande shell Unix, tâche cron ou dépendance spécifique à Linux n’est utilisée. Le compte qui exécute la commande doit pouvoir créer des fichiers dans `backend/src/data/arcep/raw` et `processed`, créer le fichier temporaire et remplacer `metadata.json`. Les ACL ont été consultées en lecture seule; aucune écriture de diagnostic n’a été faite. Le comportement effectif de remplacement par renommage sous Windows, notamment si un fichier est verrouillé ou un antivirus intervient, n’a pas été éprouvé dans cet audit.

Le script dépend d’un accès HTTPS sortant à `extranet.arcep.fr`, d’une réponse compatible avec les pages et les CSV attendus et d’un runtime Node adapté. Il ne configure pas explicitement de proxy; dans un réseau qui exige un proxy applicatif configuré, cet élément peut empêcher `fetch` de joindre la source. Comme aucun téléchargement ni appel distant n’était autorisé par le protocole de cet audit, la résolution DNS, TLS, les redirections et le comportement actuel des URL n’ont pas été mesurés. On ne peut donc pas affirmer que le pare-feu ou le réseau local est la cause.

Les fichiers du dépôt ne contiennent pas de tâche planifiée Windows ou cron. `frontend/genezio.yaml` décrit uniquement la publication du frontend; aucune configuration de déploiement du backend ou du planificateur de production n’a été trouvée. Une tâche Windows ou un ordonnanceur hébergé hors du dépôt reste possible, mais ne peut pas être confirmé depuis ces fichiers.

## 6. Validation et protection des données existantes

### Garanties présentes

- Les réponses HTTP non réussies, les redirections non autorisées, les délais dépassés et les tailles excessives provoquent un échec avant publication du nouveau pointeur.
- Le schéma CSV, les en-têtes et plusieurs champs essentiels sont vérifiés avant génération.
- Les nouveaux CSV et index ont des noms versionnés par empreinte; le script ne réécrit pas intentionnellement les fichiers d’une génération précédente.
- `metadata.json` est publié après les fichiers sources et l’index. Une erreur antérieure à cette publication laisse normalement l’ancienne génération active; des fichiers non référencés peuvent rester sur disque.
- L’API charge le chemin d’index figurant dans `metadata.json`, vérifie que le chemin est relatif et refuse le résumé si le compte d’index ne concorde pas avec les comptes de métadonnées.
- `/api/arcep/summary` renvoie un résumé et des agrégats, pas l’index complet. Le téléchargement est exécuté hors des routes de recherche; le script n’accède à aucun numéro recherché, IP ou identité de visiteur. Morgan exclut l’URL et l’adresse du client.

### Lacunes et risques

1. **Risque d’artefact partiel versionné — priorité élevée.** `writeImmutable` écrit directement au chemin définitif avec `flag: "wx"`. Si le processus est interrompu après création du fichier, un fichier tronqué peut rester. Lors d’une relance, `EEXIST` est ignoré sans recalculer l’empreinte ni parser le fichier existant; le script peut ensuite publier des métadonnées pointant sur cet artefact. La même logique s’applique aux CSV bruts et à l’index.
2. **Contrôle de complétude limité — priorité élevée.** Le nombre de lignes traité est calculé à partir du CSV reçu et enregistré comme compte de référence. Aucun minimum attendu, comparaison à une version précédente, seuil de variation, signature ou manifeste officiel n’est contrôlé. Un export tronqué mais syntaxiquement valide et dont chaque ligne restante passe les validations pourrait être activé. `buildArcepIndex` ne vérifie pas les chevauchements de plages, et valide la forme de la date sans vérifier que le jour existe réellement au calendrier. `EZABPQM` doit être un en-tête présent mais son contenu vide est transformé en `null`.
3. **La page de provenance est une dépendance bloquante — priorité moyenne.** Les deux pages HTML et les deux CSV sont réunis dans un même `Promise.all`. Une erreur HTTP, réseau ou de délai sur une page, même si les deux CSV sont accessibles, rejette l’ensemble et empêche l’import. Pour les pages, les redirections par défaut de `fetch` ne sont pas restreintes à l’hôte ARCEP, contrairement aux téléchargements CSV.
4. **Réponse 200 de mauvais type — priorité moyenne.** La taille et les colonnes attendues empêchent la plupart des pages d’erreur d’être prises pour un CSV, mais le type MIME, un marqueur d’export officiel, les BOM/encodages alternatifs et le caractère complet annoncé du jeu ne sont pas contrôlés séparément.
5. **Date ambiguë et absence de date de contrôle — priorité moyenne.** Une date de fiche peut être enregistrée comme `publishedDate` même si les octets du fichier sont inchangés. Quand une date n’est pas trouvée, la branche génération identique conserve l’ancienne valeur plutôt que de noter explicitement que la page n’a pas fourni de date. Aucune trace de dernière vérification ou de résultat de téléchargement n’existe.
6. **Écritures concurrentes — priorité moyenne.** Aucun verrou n’empêche deux lancements simultanés. Les chemins versionnés limitent les collisions de contenu, mais plusieurs processus peuvent publier successivement des pointeurs différents et rencontrer les cas `EEXIST` non vérifiés.
7. **Échec de lecture des métadonnées — priorité moyenne.** Toute erreur de lecture ou de JSON invalide est convertie en `null`, comme si aucune génération active n’existait. Le script peut alors tenter de publier une nouvelle génération sans distinguer explicitement des métadonnées absentes de métadonnées corrompues.
8. **Remplacement Windows non éprouvé.** L’écriture temporaire des métadonnées est dans le même dossier et le renommage intervient en dernier, mais les tests présents ne simulent ni verrou Windows ni échec de renommage. L’atomicité effective en cas de panne système n’est donc pas garantie par les éléments observés ici.

Les anciens CSV et index ne sont pas supprimés, ce qui facilite la conservation d’une génération antérieure mais augmente le volume disque au fil des mises à jour. Aucun nettoyage automatique n’a été trouvé.

## 7. Couverture des tests existants

Les tests vérifient le parsing de CSV ANSI, les guillemets et nombres de colonnes, le rapprochement exact CE et les bornes de recherche. Un test lit les CSV **déjà présents**, compare leurs SHA-256 aux métadonnées, charge l’index actif, compare les comptes et exerce les routes API. D’autres cas vérifient la route avec des données synthétiques et les réponses en cas de données absentes ou incohérentes.

**Aucun test n’exécute ou n’importe `backend/scripts/arcepUpdate.js`.** Ce script exécute des requêtes à son chargement et n’expose pas d’injection de transport ou de système de fichiers; les tests ne couvrent donc pas :

- téléchargement, redirections, codes HTTP, timeout, dépassement de taille ou échec réseau;
- extraction de date HTML, marqueur absent et ambiguïté entre date de fiche et date du fichier;
- réponse sans changement, comparaison des empreintes, ou mise à jour seule de la date de provenance;
- changement réel d’empreinte et production d’une nouvelle génération;
- validation des exports téléchargés et rejet d’un jeu partiel mais syntaxiquement cohérent;
- échec à chaque étape d’écriture, interruption partielle, `EEXIST`, vérification d’un artefact déjà présent, renommage final et conservation du pointeur antérieur;
- lancement simultané, permissions, fichiers verrouillés, renommage sous Windows, ou mise à jour en production;
- absence de transmission de données personnelles par le script. Par inspection, le mécanisme de mise à jour ne reçoit pas de recherches utilisateur; les tests de confidentialité applicatifs sont dans `backend/test/api.test.js` et portent sur les recherches, non sur l’import.

Le test de hash existant contrôle les octets lus après checkout. Une autre étude locale (`docs/etudes/AUDIT_COUVERTURE_DONNEES_ARCEP.md`) signale un risque de conversion CRLF sous Windows susceptible de faire différer ces octets des empreintes du fichier source; cette possibilité n’a pas été retestée ici.

## 8. Différences local / production et limites du diagnostic

Le code fournit les mêmes URL, délais, validations et chemins relatifs quel que soit l’environnement. La différence vient de l’endroit où la commande est lancée, du Node utilisé, de la connectivité sortante, des ACL et du fait que les fichiers modifiés doivent être ceux que lit réellement le backend. Le dépôt ne prouve pas qu’une tâche de production lance l’import, ni que le backend en production partage le volume local du projet.

La date postérieure de la fiche ARCEP est un signal pour contrôler les sources, pas une preuve d’une nouvelle version de MAJNUM. Comme la récupération des CSV n’a pas été exécutée et qu’aucun hash distant n’a été recueilli, cet audit ne peut établir si l’export a changé, si l’URL répond aujourd’hui, ni pourquoi une exécution réelle passée aurait échoué.

## 9. Corrections recommandées par priorité

1. **P1 — rendre les publications d’artefacts récupérables et vérifiables.** Écrire chaque CSV et index dans un temporaire unique, valider son contenu, vérifier son empreinte et le publier sans écraser un artefact existant; si la destination existe, vérifier exactement l’artefact au lieu d’ignorer `EEXIST`. Ne basculer le pointeur actif qu’après relecture et contrôle complet des fichiers publiés.
2. **P1 — ajouter des garde-fous de complétude.** Comparer le nombre de lignes et les distributions avec l’ancienne génération, définir un seuil explicite d’écart nécessitant validation, contrôler doublons/chevauchements et valider les dates calendaires. Un contrôle automatique doit échouer sans modifier le pointeur si un changement de volume inattendu survient.
3. **P1 — isoler le moteur d’import pour le rendre testable.** Séparer récupération, validation, construction et activation; injecter transport et accès aux fichiers; empêcher l’exécution réseau à l’import du module. Garder la commande CLI comme seul déclencheur explicite tant qu’une politique de planification n’est pas décidée.
4. **P2 — dissocier les pages d’information de l’import des CSV.** Une indisponibilité de la fiche ne devrait pas empêcher la validation du contenu récupéré; encadrer aussi les redirections des pages HTML par une politique d’hôtes autorisés.
5. **P2 — distinguer les dates et tracer les contrôles.** Enregistrer séparément date de page/fiche, date du fichier si l’ARCEP la fournit, heure de récupération, empreintes et heure d’activation. Ne jamais présenter la date de fiche comme date du contenu sans preuve de son libellé.
6. **P2 — documenter et décider du déclenchement.** Si une actualisation périodique est voulue, définir fréquence, alertes d’échec, droits du compte, emplacement persistant et stratégie Windows ou de production; aucune tâche automatique n’est actuellement fournie par le dépôt.
7. **P2 — vérifier l’accès du poste sans activer de mise à jour.** Après autorisation opérationnelle distincte, effectuer d’abord une sonde réseau sans enregistrer de données et vérifier les URL, redirections et proxy. Pour un essai d’import éventuel, utiliser une copie isolée du dépôt et des données, puis comparer hashes/comptes avant toute activation réelle.

## 10. Tests à prévoir après correction

- Tests unitaires déterministes de parsing, en-têtes, lignes obligatoires, dates calendaires, doublons, chevauchements et limites de taille.
- Tests du transport simulé : succès, redirection autorisée/interdite, statut 304 si une stratégie conditionnelle est ajoutée, erreurs 4xx/5xx, timeout, corps interrompu et flux dépassant la taille maximale.
- Scénario identique : même CSV et même génération n’écrivent pas de nouvel index; les métadonnées de contrôle/publication sont mises à jour selon une règle explicite.
- Scénario modifié : deux empreintes différentes produisent un nouvel index cohérent et seul le pointeur final change.
- Scénarios de fichiers invalides ou incomplets, variation de volume hors seuil, write/rename refusé, arrêt après chaque étape, artefact versionné déjà présent valide ou corrompu : le pointeur précédent doit rester actif.
- Test de non-régression des routes : l’API continue de répondre avec l’ancien snapshot après échec d’import et ne transmet jamais l’index complet.
- Tests d’intégration sur Windows, notamment chemins, fichiers verrouillés, remplacement de `metadata.json` et processus interrompu. Exécuter également un test séparé dans un environnement de déploiement réel avant d’affirmer que son ordonnanceur et son stockage fonctionnent.

## 11. Conclusion explicite

| Capacité depuis l’environnement local | Conclusion fondée sur le dépôt |
|---|---|
| Détecter qu’un CSV a changé | **Oui, après lancement manuel et téléchargement réussi**, par SHA-256 du contenu. Aucun détecteur périodique n’existe. |
| Télécharger une nouvelle version | **Prévu par le code**, avec HTTPS, délai, taille et redirections limités. Le succès réseau réel sur ce poste n’a pas été vérifié. |
| Valider le fichier | **Partiellement oui** : parsing, colonnes et règles de champs de base; contrôles de complétude, chevauchements, validité calendaire et artefacts existants insuffisants. |
| Intégrer/activer une génération | **Oui dans le chemin nominal**, par index versionné puis publication des métadonnées en dernier. La récupération sûre d’un artefact partiel `EEXIST` et l’atomicité Windows restent à corriger ou tester. |
| S’actualiser automatiquement | **Non d’après le dépôt** : aucune tâche planifiée ou intégration au démarrage/API n’a été trouvée. Une tâche système ou production hors dépôt demeure inconnue. |

Ainsi, SpamPatrol possède un import manuel capable en principe de détecter et d’intégrer une nouvelle version locale, mais l’audit ne permet pas de certifier la connectivité distante actuelle ni une intégration sûre dans tous les cas d’échec. La cause avérée de l’absence de rafraîchissement automatique est l’absence d’ordonnanceur. La cause d’un éventuel échec lors d’une exécution manuelle ne peut être établie sans diagnostic réseau et journal d’exécution, qui n’ont pas été sollicités ni collectés dans cet audit.
