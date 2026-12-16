# 3D Converter — avant / après

Convertisseur de modèles 3D qui tourne entièrement dans le navigateur (aucun envoi
de fichier sur un serveur), avec une vue **avant** et une vue **après** pour vérifier
que les textures ont bien survécu à la conversion.

- **À gauche (AVANT)** : dépose ton modèle (glisser-déposer, sélection multiple,
  dossier complet ou `.zip`). Il s'affiche en 3D avec ses textures.
- **À droite (APRÈS)** : choisis l'extension de sortie. Le fichier converti est
  **relu depuis le fichier produit** et affiché en 3D : ce que tu vois à droite est
  exactement ce que tu télécharges.
- Les caméras sont synchronisées pour comparer les deux vues sous le même angle,
  les textures sont listées en miniatures (clic = aperçu en grand) et un compteur
  indique si toutes les textures ont été conservées.

## Lancer l'appli

Prérequis : [Node.js](https://nodejs.org) 18 ou plus récent.

```bash
npm install      # installe les dépendances et copie assimp (WebAssembly) dans public/vendor
npm run dev      # lance l'appli sur http://localhost:5173
```

Version de production (fichiers statiques dans `dist/`, à héberger n'importe où) :

```bash
npm run build
npm run preview  # pour la tester en local
```

## Télécharger une version prête à l'emploi (GitHub)

Le workflow `.github/workflows/build.yml` construit l'appli à chaque push, comme pour
remesh :

- **Onglet Actions** → dernier run « build » → section **Artifacts** :
  `3d-converter-windows` (`.exe`), `3d-converter-macos`, `3d-converter-linux`
  et `3d-converter-web`.
- **Onglet Releases** : les mêmes fichiers zippés, dans la Release `v<version>`
  (version lue dans `package.json`, mise à jour à chaque push sur `main`).

Les exécutables sont autonomes (Node.js embarqué, aucune installation) : un double-clic
lance un petit serveur local et ouvre l'appli dans le navigateur. Garde la fenêtre
ouverte pendant l'utilisation.

- **Windows** : SmartScreen peut avertir (exécutable non signé) → « Informations
  complémentaires » → « Exécuter quand même ».
- **macOS** : clic droit → **Ouvrir** la première fois (exécutable non notarié).

Construire l'exécutable soi-même : `npm run build:exe` → `release/3d-converter(.exe)`.

L'appli peut aussi être publiée en ligne (`.github/workflows/pages.yml`) : à activer une
fois dans *Settings → Pages → Source : GitHub Actions*.

## Formats

### Lecture (vue AVANT)

| Format | Textures |
| --- | --- |
| `.glb`, `.gltf` (+ `.bin` + images, Draco, Meshopt, KTX2) | ✓ |
| `.fbx` (binaire et ASCII, textures embarquées ou à côté) | ✓ |
| `.obj` + `.mtl` + images | ✓ |
| `.dae` (Collada) | ✓ |
| `.usdz`, `.usda`, `.usdc` | ✓ |
| `.3mf` | ✓ (couleur) |
| `.3ds`, `.wrl` (VRML), `.lwo` | ✓ |
| `.ply` | couleurs de sommets, + texture via `comment TextureFile` |
| `.stl`, `.amf` | géométrie (+ couleurs) |
| `.x`, `.blend` (ancien), `.ase`, `.ms3d`, `.off`, `.ifc`, `.dxf`, `.b3d`, `.smd`, `.ac`, `.md2`, `.md3`, `.md5mesh`, `.x3d`… | via assimp (WebAssembly) |

Les textures référencées par le modèle sont retrouvées par chemin puis par nom de
fichier (sans tenir compte de la casse). Si une texture manque, un avertissement
l'indique : dépose-la avec le modèle ou dépose un `.zip` complet.

### Écriture (vue APRÈS)

| Sortie | Textures | Ce qui est conservé / limites |
| --- | --- | --- |
| **GLB** | ✓ toutes | Le plus fidèle : PBR complet, hiérarchie, animations. |
| **glTF** (`.gltf` + `.bin` + images, en zip) | ✓ toutes | Comme le GLB, en fichiers séparés. |
| **FBX** binaire 7.4 | ✓ couleur, normales, émissif, alpha | Textures **embarquées** dans le `.fbx`. Matériau Phong : les textures rugosité/métal/AO sont remplacées par une valeur moyenne. Pose figée, pas d'animation. |
| **OBJ** + MTL (zip) | ✓ couleur, normales, émissif, alpha | Matériaux MTL (+ `Pr`/`Pm`). Objets aplatis, pas d'animation. |
| **Collada** `.dae` (zip) | ✓ couleur, normales, émissif | Matériau Phong, pose figée. |
| **USDZ** | ✓ toutes | PBR (UsdPreviewSurface), idéal pour AR Quick Look (iPhone/iPad). |
| **3MF** | ◐ couleur seulement | Textures 2D + couleurs de matériaux (impression 3D couleur). Z vers le haut. |
| **PLY** | ◐ | Couleurs de sommets « cuites » depuis la texture ; si le modèle n'a qu'une texture, elle est aussi liée (`comment TextureFile`, convention MeshLab). |
| **STL** | ✗ aucune | Le format STL ne stocke **que** la géométrie : textures, couleurs et matériaux sont perdus. L'interface le signale. |

Toutes les images sont ré-encodées en **PNG (sans perte)**. Les UV sont convertis
selon la convention de chaque format (origine en haut pour glTF, en bas pour
OBJ/FBX/Collada/3MF/PLY), et les transformations de texture (offset/repeat/rotation)
sont appliquées.

Les formats d'impression 3D (STL, PLY, 3MF, AMF) sont écrits et lus en
« Z vers le haut », comme le font les slicers et Blender.

## Structure du code

```
index.html              interface (deux panneaux avant / après)
src/main.js             logique de l'interface (drop, conversion, téléchargement)
src/viewer.js           vue 3D (Three.js, OrbitControls, éclairage, stats)
src/io/fileset.js       fichiers déposés (+ zip), résolution des textures
src/io/importers.js     lecture de tous les formats
src/io/assimp.js        repli assimp (WebAssembly) pour les formats rares
src/io/exporters.js     liste des formats de sortie + export glTF/GLB/USDZ
src/io/sceneData.js     extraction neutre (maillages, matériaux, textures PNG)
src/io/writers/         écrivains OBJ, FBX, Collada, 3MF, PLY, STL
scripts/copy-vendor.mjs copie assimp dans public/vendor (lancé par npm)
desktop/main.cjs        exécutable autonome (serveur local embarquant dist/)
scripts/build-exe.mjs   fabrique l'exécutable (Node SEA + postject)
launchers/              lanceurs Node.js pour la version web
.github/workflows/      build (exécutables + Release) et GitHub Pages
```

## Limites connues

- FBX, OBJ, Collada, 3MF, PLY et STL exportent le modèle **dans sa pose actuelle**
  (pas de squelette ni d'animation). Pour garder les animations : GLB / glTF.
- Les textures compressées pour GPU (KTX2/DDS) s'affichent mais ne peuvent pas être
  ré-encodées vers les autres formats.
- Le `.blend` moderne (Blender 2.8+) n'est pas lisible dans le navigateur :
  exporte-le d'abord en GLB depuis Blender.
