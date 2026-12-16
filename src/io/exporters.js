import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { extractScene, sanitize, shininessToRoughness, textureKey } from './sceneData.js';
import { writeOBJ } from './writers/obj.js';
import { writeFBX } from './writers/fbx.js';
import { writeDAE } from './writers/dae.js';
import { write3MF } from './writers/threemf.js';
import { writeSTL, writePLY } from './writers/mesh.js';

/**
 * Formats de sortie. `textures` : 'full' | 'partial' | 'none'.
 * `keeps` / `loses` alimentent le panneau d'information de l'interface.
 */
export const FORMATS = [
	{
		id: 'glb', label: 'GLB (glTF binaire)', ext: 'glb', textures: 'full',
		keeps: 'Textures embarquées (couleur, normales, rugosité/métal, AO, émissif), matériaux PBR, hiérarchie, animations.',
		loses: 'Rien d\'important : c\'est le format le plus fidèle.',
	},
	{
		id: 'gltf', label: 'glTF (.gltf + .bin + images)', ext: 'gltf', textures: 'full',
		keeps: 'Comme le GLB, mais en fichiers séparés (zip) : textures en PNG modifiables.',
		loses: 'Rien d\'important.',
	},
	{
		id: 'fbx', label: 'FBX (binaire 7.4)', ext: 'fbx', textures: 'full',
		keeps: 'Textures EMBARQUÉES dans le .fbx (couleur, normales, émissif, alpha), matériaux, UV, couleurs de sommets.',
		loses: 'Matériau converti en Phong (rugosité/métal approximés). Pose figée, pas d\'animation ni de squelette.',
	},
	{
		id: 'obj', label: 'OBJ + MTL + textures', ext: 'obj', textures: 'full',
		keeps: 'Textures (map_Kd, norm, map_Ke, map_d) livrées à côté en PNG, matériaux MTL (+ Pr/Pm PBR), UV, normales.',
		loses: 'Pas d\'animation ni de hiérarchie (objets aplatis). Garde le .obj, le .mtl et les PNG dans le même dossier.',
	},
	{
		id: 'dae', label: 'Collada (.dae)', ext: 'dae', textures: 'full',
		keeps: 'Textures (couleur, normales, émissif) en PNG à côté, matériaux Phong, UV, couleurs de sommets.',
		loses: 'Matériau converti en Phong. Pose figée, pas d\'animation.',
	},
	{
		id: 'usdz', label: 'USDZ (Apple / AR Quick Look)', ext: 'usdz', textures: 'full',
		keeps: 'Textures embarquées, matériaux PBR (UsdPreviewSurface), hiérarchie.',
		loses: 'Matériaux non PBR convertis en PBR. Animations limitées.',
	},
	{
		id: '3mf', label: '3MF (impression 3D couleur)', ext: '3mf', textures: 'partial',
		keeps: 'Texture de COULEUR (texture2d) + couleurs de matériaux, UV. Z vers le haut, unité mm.',
		loses: 'Normal maps, émissif, rugosité : le 3MF ne les connaît pas.',
	},
	{
		id: 'ply', label: 'PLY (couleurs de sommets)', ext: 'ply', textures: 'partial',
		keeps: 'Couleurs de sommets cuites depuis la texture + UV et texture liée (convention MeshLab « TextureFile ») quand le modèle n\'a qu\'une texture.',
		loses: 'Un seul matériau, une seule texture. La plupart des logiciels n\'affichent que les couleurs de sommets (plus floues).',
	},
	{
		id: 'stl', label: 'STL (géométrie seule)', ext: 'stl', textures: 'none',
		keeps: 'La forme uniquement (triangles). Z vers le haut.',
		loses: 'TOUTES les textures, couleurs et matériaux : le format STL ne peut pas les stocker.',
	},
];

/**
 * Exporte l'objet vers le format demandé.
 * @returns {Promise<{ files: {name: string, data: Uint8Array}[], warnings: string[] }>}
 */
export async function exportModel( formatId, object, { animations = [], baseName = 'model' } = {} ) {

	baseName = sanitize( baseName ) || 'model';
	const warnings = [];

	switch ( formatId ) {

		case 'glb': {

			const scene = toStandardMaterials( object, { keepUnlit: true } );
			const result = await new GLTFExporter().parseAsync( scene, { binary: true, animations, onlyVisible: true } );
			return { files: [ { name: `${ baseName }.glb`, data: new Uint8Array( result ) } ], warnings };

		}

		case 'gltf': {

			const scene = toStandardMaterials( object, { keepUnlit: true } );
			const json = await new GLTFExporter().parseAsync( scene, { binary: false, animations, onlyVisible: true } );
			return { files: await splitGLTF( json, baseName ), warnings };

		}

		case 'usdz': {

			const scene = toStandardMaterials( object, { keepUnlit: false } );
			const wrapper = new THREE.Scene();
			wrapper.add( scene );
			const result = await new USDZExporter().parseAsync( wrapper, {
				maxTextureSize: 8192, quickLookCompatible: true, includeAnchoringProperties: false, animations,
			} );
			if ( animations.length ) warnings.push( 'USDZ : les animations sont exportées dans la limite de ce que gère l\'exportateur (transformations d\'objets, pas de squelette).' );
			return { files: [ { name: `${ baseName }.usdz`, data: new Uint8Array( result ) } ], warnings };

		}

		default: {

			const zUp = [ '3mf', 'stl', 'ply' ].includes( formatId );
			const data = await extractScene( object, { zUp, needPixels: formatId === 'ply' } );
			warnings.push( ...data.warnings );
			if ( data.meshes.length === 0 ) throw new Error( 'Aucune surface à exporter dans ce modèle.' );
			if ( animations.length ) warnings.push( `${ formatId.toUpperCase() } : animations non exportées, le modèle est figé dans sa pose actuelle.` );
			const lost = unsupportedMaps( object, formatId );
			if ( lost.length ) warnings.push( `${ formatId.toUpperCase() } : le format n'a pas d'emplacement pour les textures PBR ${ lost.join( ', ' ) }. Elles ne sont pas conservées (rugosité/métal remplacés par une valeur moyenne) ; pour les garder, choisis GLB, glTF ou USDZ.` );

			switch ( formatId ) {

				case 'obj': return { files: writeOBJ( data, baseName ), warnings };
				case 'fbx': return { files: writeFBX( data, baseName ), warnings };
				case 'dae': return { files: writeDAE( data, baseName ), warnings };
				case '3mf': return { files: write3MF( data, baseName ), warnings: [ ...warnings, ...threeMFWarnings( data ) ] };
				case 'stl': {

					if ( data.textures.length || data.materials.some( ( m ) => m.color.some( ( c ) => c < 0.99 ) ) ) {

						warnings.push( 'STL : textures, couleurs et matériaux sont perdus — le format ne stocke que la géométrie.' );

					}

					return { files: writeSTL( data, baseName ), warnings };

				}

				case 'ply': {

					const r = writePLY( data, baseName );
					return { files: r.files, warnings: [ ...warnings, ...r.warnings ] };

				}

			}

			throw new Error( 'Format inconnu : ' + formatId );

		}

	}

}

const PBR_ONLY_MAPS = { roughnessMap: 'rugosité', metalnessMap: 'métal', aoMap: 'occlusion (AO)' };

function unsupportedMaps( object, formatId ) {

	if ( ! [ 'obj', 'fbx', 'dae', '3mf', 'ply' ].includes( formatId ) ) return [];
	const lost = new Set();
	object.traverseVisible( ( o ) => {

		if ( ! o.material ) return;
		( Array.isArray( o.material ) ? o.material : [ o.material ] ).forEach( ( m ) => {

			for ( const [ key, label ] of Object.entries( PBR_ONLY_MAPS ) ) if ( m && m[ key ] ) lost.add( label );

		} );

	} );
	return [ ...lost ];

}

function threeMFWarnings( data ) {

	const w = [];
	if ( data.materials.some( ( m ) => m.normalMap >= 0 || m.emissiveMap >= 0 ) ) w.push( '3MF : les normal maps et textures émissives ne sont pas prises en charge par le format, seule la texture de couleur est conservée.' );
	return w;

}

/**
 * Copie de la scène dont les matériaux Phong / Lambert / Toon… sont convertis
 * en MeshStandardMaterial (seul modèle bien géré par glTF et USDZ).
 * Les textures ne sont pas copiées, juste référencées.
 */
function toStandardMaterials( object, { keepUnlit } ) {

	const copy = cloneSkinned( object );
	const cache = new Map();
	const sharedTextures = new Map();

	// Plusieurs objets Texture peuvent pointer vers le même fichier image
	// (cas fréquent avec OBJ/MTL) : on les unifie pour ne l'écrire qu'une fois.
	const dedupe = ( m ) => {

		let changed = null;
		for ( const [ key, value ] of Object.entries( m ) ) {

			if ( ! value || ! value.isTexture || ! value.image ) continue;
			const k = textureKey( value ) + '|' + value.flipY + '|' + value.channel;
			if ( ! sharedTextures.has( k ) ) sharedTextures.set( k, value );
			else if ( sharedTextures.get( k ) !== value ) ( changed ||= {} )[ key ] = sharedTextures.get( k );

		}

		if ( ! changed ) return m;
		const c = m.clone();
		Object.assign( c, changed );
		return c;

	};

	const convert = ( original ) => {

		if ( ! original ) return original;
		if ( cache.has( original ) ) return cache.get( original );
		const m = dedupe( original );
		if ( m.isMeshStandardMaterial || ( keepUnlit && m.isMeshBasicMaterial ) ) {

			cache.set( original, m );
			return m;

		}

		const s = new THREE.MeshStandardMaterial();
		s.name = m.name;
		for ( const key of [ 'map', 'normalMap', 'emissiveMap', 'alphaMap', 'aoMap', 'aoMapIntensity', 'bumpMap', 'bumpScale',
			'displacementMap', 'displacementScale', 'displacementBias', 'opacity', 'transparent', 'alphaTest', 'side', 'vertexColors',
			'emissiveIntensity', 'flatShading', 'depthWrite', 'visible' ] ) {

			if ( m[ key ] !== undefined ) s[ key ] = m[ key ];

		}

		if ( m.color ) s.color.copy( m.color );
		if ( m.emissive ) s.emissive.copy( m.emissive );
		if ( m.normalScale ) s.normalScale.copy( m.normalScale );
		if ( m.isMeshBasicMaterial ) {

			// matériau « sans éclairage » : USDZ n'a pas d'équivalent, approximé par un matériau mat
			s.roughness = 1;
			s.metalness = 0;

		} else {

			s.roughness = m.shininess !== undefined ? shininessToRoughness( m.shininess ) : 1;
			s.metalness = 0;

		}

		cache.set( original, s );
		return s;

	};

	copy.traverse( ( o ) => {

		if ( o.material ) o.material = Array.isArray( o.material ) ? o.material.map( convert ) : convert( o.material );

	} );

	return copy;

}

/** Sépare un .gltf « tout embarqué » en .gltf + .bin + images. */
async function splitGLTF( json, baseName ) {

	const files = [];
	const used = new Set();
	const decode = async ( uri ) => new Uint8Array( await ( await fetch( uri ) ).arrayBuffer() );

	if ( json.buffers ) for ( let i = 0; i < json.buffers.length; i ++ ) {

		const b = json.buffers[ i ];
		if ( b.uri && b.uri.startsWith( 'data:' ) ) {

			const name = json.buffers.length > 1 ? `${ baseName }_${ i }.bin` : `${ baseName }.bin`;
			files.push( { name, data: await decode( b.uri ) } );
			b.uri = name;

		}

	}

	if ( json.images ) for ( let i = 0; i < json.images.length; i ++ ) {

		const img = json.images[ i ];
		if ( img.uri && img.uri.startsWith( 'data:' ) ) {

			const ext = img.uri.startsWith( 'data:image/jpeg' ) ? 'jpg' : img.uri.startsWith( 'data:image/webp' ) ? 'webp' : 'png';
			let base = sanitize( img.name ) || `texture_${ i }`;
			while ( used.has( base ) ) base += '_';
			used.add( base );
			const name = `textures/${ base }.${ ext }`;
			files.push( { name, data: await decode( img.uri ) } );
			img.uri = name;
			delete img.mimeType;

		}

	}

	files.unshift( { name: `${ baseName }.gltf`, data: new TextEncoder().encode( JSON.stringify( json, null, 2 ) ) } );
	return files;

}
