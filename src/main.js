import { zipSync } from 'fflate';
import { Viewer, modelStats } from './viewer.js';
import { FileSet } from './io/fileset.js';
import { loadFileSet } from './io/importers.js';
import { exportModel, FORMATS } from './io/exporters.js';
import { textureToCanvas } from './io/sceneData.js';

const $ = ( id ) => document.getElementById( id );

const before = new Viewer( $( 'view-before' ) );
const after = new Viewer( $( 'view-after' ) );

const state = {
	source: null, // { object, animations, main, fileSet }
	output: null, // { files, format }
	job: 0,
};

// --- Choix du format --------------------------------------------------------

const ICON = { full: '✓ Textures conservées', partial: '◐ Textures partielles', none: '✗ Pas de textures' };
for ( const f of FORMATS ) {

	const opt = document.createElement( 'option' );
	opt.value = f.id;
	opt.textContent = `.${ f.ext } — ${ f.label }${ f.textures === 'none' ? '  (sans textures)' : f.textures === 'partial' ? '  (textures partielles)' : '' }`;
	$( 'format' ).appendChild( opt );

}

$( 'format' ).value = localStorage.getItem( 'format' ) || 'glb';
showFormatInfo();
$( 'format' ).addEventListener( 'change', () => {

	localStorage.setItem( 'format', $( 'format' ).value );
	showFormatInfo();
	convert();

} );

function currentFormat() {

	return FORMATS.find( ( f ) => f.id === $( 'format' ).value );

}

function showFormatInfo() {

	const f = currentFormat();
	$( 'format-info' ).innerHTML = `
		<div><span class="badge ${ f.textures }">${ ICON[ f.textures ] }</span>${ escapeHTML( f.label ) }</div>
		<div><b>Conservé :</b> ${ escapeHTML( f.keeps ) }</div>
		<div><b>Limites :</b> ${ escapeHTML( f.loses ) }</div>`;

}

// --- Chargement (vue AVANT) -------------------------------------------------

$( 'file-input' ).addEventListener( 'change', async ( e ) => {

	if ( e.target.files.length ) await openFileSet( await FileSet.fromFileList( e.target.files ) );
	e.target.value = '';

} );

$( 'dir-input' ).addEventListener( 'change', async ( e ) => {

	if ( e.target.files.length ) await openFileSet( await FileSet.fromFileList( e.target.files ) );
	e.target.value = '';

} );

$( 'drop-hint' ).addEventListener( 'click', () => $( 'file-input' ).click() );

let dragDepth = 0;
window.addEventListener( 'dragenter', ( e ) => {

	e.preventDefault();
	dragDepth ++;
	$( 'drop-overlay' ).hidden = false;

} );
window.addEventListener( 'dragleave', () => {

	if ( -- dragDepth <= 0 ) {

		dragDepth = 0;
		$( 'drop-overlay' ).hidden = true;

	}

} );
window.addEventListener( 'dragover', ( e ) => e.preventDefault() );
window.addEventListener( 'drop', async ( e ) => {

	e.preventDefault();
	dragDepth = 0;
	$( 'drop-overlay' ).hidden = true;
	if ( ! e.dataTransfer ) return;
	await openFileSet( await FileSet.fromDataTransfer( e.dataTransfer ) );

} );

async function openFileSet( fileSet ) {

	const job = ++ state.job;
	setBusy( 'before', true );
	clearList( 'before-warnings' );

	try {

		const result = await loadFileSet( fileSet, { renderer: before.renderer } );
		if ( job !== state.job ) return;

		if ( state.source ) state.source.fileSet.dispose();
		state.source = { ...result, fileSet };
		before.setModel( result.object, result.animations );
		$( 'drop-hint' ).hidden = true;
		$( 'before-name' ).textContent = result.main.path + ( fileSet.files.length > 1 ? `  (+${ fileSet.files.length - 1 } fichier(s))` : '' );
		$( 'before-name' ).title = fileSet.files.map( ( f ) => f.path ).join( '\n' );
		showStats( 'before', result.object );
		showSourceInfo( result, fileSet );
		result.warnings.forEach( ( w ) => addItem( 'before-warnings', w ) );
		setBusy( 'before', false );
		await convert();

	} catch ( err ) {

		console.error( err );
		setBusy( 'before', false );
		addItem( 'before-warnings', 'Échec du chargement : ' + ( err.message || err ), 'error' );

	}

}

// --- Conversion (vue APRÈS) -------------------------------------------------

async function convert() {

	if ( ! state.source ) return;
	const job = ++ state.job;
	const format = currentFormat();
	setBusy( 'after', true );
	$( 'download' ).disabled = true;
	clearList( 'after-warnings' );
	clearList( 'after-files' );

	try {

		const baseName = state.source.main.name.replace( /\.[^.]+$/, '' );
		const { files, warnings } = await exportModel( format.id, state.source.object, {
			animations: state.source.animations, baseName,
		} );
		if ( job !== state.job ) return;

		// Relecture du fichier produit : la vue APRÈS montre le vrai résultat.
		const outSet = new FileSet();
		files.forEach( ( f ) => outSet.add( f.name, f.data ) );
		const reloaded = await loadFileSet( outSet, { renderer: after.renderer } );
		if ( job !== state.job ) return;

		if ( state.output ) state.output.fileSet.dispose();
		state.output = { files, format, fileSet: outSet, baseName };
		after.setModel( reloaded.object, reloaded.animations );
		$( 'after-hint' ).hidden = true;
		if ( $( 'sync' ).checked ) after.copyCameraFrom( before );

		showStats( 'after', reloaded.object, modelStats( state.source.object ) );
		files.forEach( ( f ) => addItem( 'after-files', `${ f.name } — ${ formatBytes( f.data.length ) }` ) );
		[ ...warnings, ...reloaded.warnings ].forEach( ( w ) => addItem( 'after-warnings', w ) );
		$( 'download' ).disabled = false;

	} catch ( err ) {

		console.error( err );
		after.clear();
		$( 'after-hint' ).hidden = false;
		addItem( 'after-warnings', 'Échec de la conversion : ' + ( err.message || err ), 'error' );

	} finally {

		if ( job === state.job ) setBusy( 'after', false );

	}

}

$( 'download' ).addEventListener( 'click', () => {

	const out = state.output;
	if ( ! out ) return;
	if ( out.files.length === 1 ) {

		download( out.files[ 0 ].name, out.files[ 0 ].data );

	} else {

		const entries = {};
		out.files.forEach( ( f ) => entries[ f.name ] = [ f.data, { level: /\.(png|jpe?g|webp)$/i.test( f.name ) ? 0 : 6 } ] );
		download( `${ out.baseName }_${ out.format.ext }.zip`, zipSync( entries ) );

	}

} );

function download( name, data ) {

	const url = URL.createObjectURL( new Blob( [ data ] ) );
	const a = document.createElement( 'a' );
	a.href = url;
	a.download = name;
	document.body.appendChild( a );
	a.click();
	a.remove();
	setTimeout( () => URL.revokeObjectURL( url ), 10000 );

}

// --- Options d'affichage ----------------------------------------------------

let syncing = false;
const link = ( from, to ) => from.addEventListener( 'camerachange', () => {

	if ( ! $( 'sync' ).checked || syncing || ! to.model ) return;
	syncing = true;
	to.copyCameraFrom( from );
	syncing = false;

} );
link( before, after );
link( after, before );

$( 'sync' ).addEventListener( 'change', () => {

	if ( $( 'sync' ).checked && after.model ) after.copyCameraFrom( before );

} );

$( 'wire' ).addEventListener( 'change', () => {

	before.setWireframe( $( 'wire' ).checked );
	after.setWireframe( $( 'wire' ).checked );

} );

// --- Affichage des infos ----------------------------------------------------

const SLOT_LABEL = {
	map: 'couleur', normalMap: 'normales', emissiveMap: 'émissif', alphaMap: 'alpha', aoMap: 'AO',
	roughnessMap: 'rugosité', metalnessMap: 'métal', bumpMap: 'relief', specularMap: 'spéculaire', lightMap: 'lumière',
};

function showStats( side, object, reference = null ) {

	const s = modelStats( object );
	let texCompare = '';
	if ( reference ) {

		const ok = s.textures.length >= reference.textures.length;
		texCompare = reference.textures.length === 0 ? ''
			: ok ? ` <span class="ok">✓ toutes les textures conservées</span>`
				: ` <span class="ko">⚠ ${ s.textures.length } sur ${ reference.textures.length } (voir limites du format)</span>`;

	}

	$( `${ side }-stats` ).innerHTML = `
		<span><b>${ s.meshes }</b> maillage(s)</span>
		<span><b>${ s.triangles.toLocaleString( 'fr-FR' ) }</b> triangles</span>
		<span><b>${ s.materials }</b> matériau(x)</span>
		<span><b>${ s.textures.length }</b> texture(s)${ texCompare }</span>`;

	const thumbs = $( `${ side }-thumbs` );
	thumbs.innerHTML = '';
	for ( const { texture, slots } of s.textures ) {

		const src = textureToCanvas( texture );
		if ( ! src ) continue;
		const div = document.createElement( 'div' );
		div.className = 'thumb';
		const c = document.createElement( 'canvas' );
		c.width = 112;
		c.height = 112;
		c.getContext( '2d' ).drawImage( src, 0, 0, 112, 112 );
		c.title = `${ texture.name || 'texture' } — ${ src.width }×${ src.height }`;
		c.addEventListener( 'click', () => openPreview( src ) );
		const label = document.createElement( 'span' );
		label.textContent = [ ...slots ].map( ( x ) => SLOT_LABEL[ x ] || x ).join( ', ' );
		div.append( c, label );
		thumbs.appendChild( div );

	}

}

function openPreview( canvas ) {

	const overlay = document.createElement( 'div' );
	overlay.className = 'preview';
	const c = document.createElement( 'canvas' );
	c.width = canvas.width;
	c.height = canvas.height;
	c.getContext( '2d' ).drawImage( canvas, 0, 0 );
	overlay.appendChild( c );
	overlay.addEventListener( 'click', () => overlay.remove() );
	document.body.appendChild( overlay );

}

function showSourceInfo( result, fileSet ) {

	const ext = result.main.ext;
	const others = fileSet.files.filter( ( f ) => f !== result.main );
	const images = others.filter( ( f ) => /^(png|jpe?g|webp|gif|bmp|tga|tiff?|dds|ktx2|exr|hdr)$/.test( f.ext ) ).length;
	const anim = result.animations.length ? ` · ${ result.animations.length } animation(s)` : '';
	$( 'source-info' ).innerHTML = `
		<div><span class="badge neutral">.${ escapeHTML( ext ) }</span>${ escapeHTML( result.main.path ) }${ anim }</div>
		<div><b>Fichiers fournis :</b> ${ fileSet.files.length } (dont ${ images } image(s) externe(s))${ others.length ? ' — ' + escapeHTML( others.slice( 0, 6 ).map( ( f ) => f.name ).join( ', ' ) ) + ( others.length > 6 ? '…' : '' ) : '' }</div>`;

}

function setBusy( side, on ) {

	$( `busy-${ side }` ).hidden = ! on;

}

function addItem( listId, text, cls ) {

	const li = document.createElement( 'li' );
	li.textContent = text;
	if ( cls ) li.className = cls;
	$( listId ).appendChild( li );

}

function clearList( id ) {

	$( id ).innerHTML = '';

}

function formatBytes( n ) {

	if ( n < 1024 ) return n + ' o';
	if ( n < 1024 * 1024 ) return ( n / 1024 ).toFixed( 1 ) + ' Ko';
	return ( n / 1024 / 1024 ).toFixed( 1 ) + ' Mo';

}

function escapeHTML( s ) {

	return s.replace( /[&<>"]/g, ( c ) => ( { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } )[ c ] );

}

// Accès pour les tests automatisés / la console
window.__converter = { before, after, state, openFileSet, convert, FileSet };
