import { mergeMeshes } from '../sceneData.js';

/**
 * STL binaire : géométrie seule. Le format ne connaît ni UV, ni matériau,
 * ni texture — c'est une limite du format, pas de l'outil.
 * Données attendues en Z vers le haut (extractScene(…, { zUp: true })).
 */
export function writeSTL( data, baseName ) {

	const m = mergeMeshes( data.meshes );
	const out = new Uint8Array( 84 + m.triangleCount * 50 );
	const dv = new DataView( out.buffer );
	out.set( new TextEncoder().encode( 'Exporte par 3D Converter'.padEnd( 80, ' ' ) ), 0 );
	dv.setUint32( 80, m.triangleCount, true );

	let o = 84;
	const p = m.positions;
	for ( let t = 0; t < m.triangleCount; t ++ ) {

		const [ a, b, c ] = [ m.triangles[ t * 3 ], m.triangles[ t * 3 + 1 ], m.triangles[ t * 3 + 2 ] ];
		const ux = p[ b * 3 ] - p[ a * 3 ], uy = p[ b * 3 + 1 ] - p[ a * 3 + 1 ], uz = p[ b * 3 + 2 ] - p[ a * 3 + 2 ];
		const vx = p[ c * 3 ] - p[ a * 3 ], vy = p[ c * 3 + 1 ] - p[ a * 3 + 1 ], vz = p[ c * 3 + 2 ] - p[ a * 3 + 2 ];
		let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
		const len = Math.hypot( nx, ny, nz ) || 1;
		nx /= len; ny /= len; nz /= len;
		for ( const val of [ nx, ny, nz ] ) {

			dv.setFloat32( o, val, true );
			o += 4;

		}

		for ( const k of [ a, b, c ] ) {

			for ( let j = 0; j < 3; j ++ ) {

				dv.setFloat32( o, p[ k * 3 + j ], true );
				o += 4;

			}

		}

		o += 2; // attribute byte count

	}

	return [ { name: `${ baseName }.stl`, data: out } ];

}

/**
 * PLY binaire avec :
 *  - UV (s, t) + « comment TextureFile » (convention MeshLab) et l'image à côté ;
 *  - couleurs de sommets « cuites » depuis la texture et la couleur du matériau,
 *    pour que les logiciels qui ignorent les textures PLY (la plupart) affichent
 *    quand même les couleurs.
 * Le PLY ne référence qu'UNE texture : avec plusieurs textures, seule la
 * principale est liée, les autres parties gardent leurs couleurs cuites.
 * Données attendues en Z vers le haut (extractScene(…, { zUp: true, needPixels: true })).
 */
export function writePLY( data, baseName ) {

	const m = mergeMeshes( data.meshes );
	const warnings = [];

	// texture principale = la plus utilisée (en nombre de triangles)
	const usage = new Map();
	for ( let t = 0; t < m.triangleCount; t ++ ) {

		const mat = data.materials[ m.triMaterial[ t ] ];
		if ( mat.map >= 0 && data.textures[ mat.map ].png ) usage.set( mat.map, ( usage.get( mat.map ) || 0 ) + 1 );

	}

	// Le PLY ne lie qu'une texture à TOUT le maillage : on ne la lie que si
	// chaque triangle l'utilise, sinon tout passe en couleurs de sommets.
	let mainTex = - 1;
	if ( usage.size === 1 && [ ...usage.values() ][ 0 ] === m.triangleCount ) mainTex = [ ...usage.keys() ][ 0 ];
	else if ( usage.size > 0 ) warnings.push( `PLY : le format ne peut lier qu'une seule texture à tout le modèle (ici ${ usage.size } texture(s) et/ou des parties sans texture). Les textures sont donc « cuites » en couleurs de sommets : rendu plus flou que l'original.` );

	// couleurs cuites par sommet
	const colors = new Uint8Array( m.vertexCount * 4 );
	const vertexMaterial = new Int32Array( m.vertexCount ).fill( - 1 );
	for ( let t = 0; t < m.triangleCount; t ++ ) for ( let j = 0; j < 3; j ++ ) vertexMaterial[ m.triangles[ t * 3 + j ] ] = m.triMaterial[ t ];
	const vertexColorsOf = ( vi ) => {

		const mesh = data.meshes[ m.vertexMesh[ vi ] ];
		if ( ! mesh.colors ) return null;
		let local = vi;
		for ( let k = 0; k < m.vertexMesh[ vi ]; k ++ ) local -= data.meshes[ k ].positions.length / 3;
		return [ mesh.colors[ local * 3 ], mesh.colors[ local * 3 + 1 ], mesh.colors[ local * 3 + 2 ] ];

	};

	for ( let i = 0; i < m.vertexCount; i ++ ) {

		const mat = data.materials[ vertexMaterial[ i ] ];
		let c = mat ? [ ...mat.color ] : [ 0.8, 0.8, 0.8 ];
		let a = mat ? mat.opacity : 1;
		const vc = mat && mat.vertexColors ? vertexColorsOf( i ) : null;
		if ( vc ) c = c.map( ( x, k ) => x * vc[ k ] );
		const tex = mat && mat.map >= 0 ? data.textures[ mat.map ] : null;
		if ( tex && tex.pixels ) {

			const u = m.uvs[ i * 2 ] - Math.floor( m.uvs[ i * 2 ] );
			const v = m.uvs[ i * 2 + 1 ] - Math.floor( m.uvs[ i * 2 + 1 ] );
			const x = Math.min( tex.width - 1, Math.floor( u * tex.width ) );
			const y = Math.min( tex.height - 1, Math.floor( ( 1 - v ) * tex.height ) );
			const o = ( y * tex.width + x ) * 4;
			// texture sRGB × couleur sRGB : approximation suffisante pour un aperçu
			c = c.map( ( val, k ) => val * tex.pixels.data[ o + k ] / 255 );
			a *= tex.pixels.data[ o + 3 ] / 255;

		}

		colors[ i * 4 ] = Math.round( c[ 0 ] * 255 );
		colors[ i * 4 + 1 ] = Math.round( c[ 1 ] * 255 );
		colors[ i * 4 + 2 ] = Math.round( c[ 2 ] * 255 );
		colors[ i * 4 + 3 ] = Math.round( a * 255 );

	}

	const hasUV = mainTex >= 0;
	const texName = hasUV ? data.textures[ mainTex ].name : null;
	const header = [
		'ply', 'format binary_little_endian 1.0', 'comment Exporte par 3D Converter',
		...( hasUV ? [ `comment TextureFile ${ texName }` ] : [] ),
		`element vertex ${ m.vertexCount }`,
		'property float x', 'property float y', 'property float z',
		'property float nx', 'property float ny', 'property float nz',
		...( hasUV ? [ 'property float s', 'property float t' ] : [] ),
		'property uchar red', 'property uchar green', 'property uchar blue', 'property uchar alpha',
		`element face ${ m.triangleCount }`,
		'property list uchar int vertex_indices',
		'end_header', '',
	].join( '\n' );

	const headerBytes = new TextEncoder().encode( header );
	const vertexSize = 24 + ( hasUV ? 8 : 0 ) + 4;
	const out = new Uint8Array( headerBytes.length + m.vertexCount * vertexSize + m.triangleCount * 13 );
	out.set( headerBytes, 0 );
	const dv = new DataView( out.buffer );
	let o = headerBytes.length;

	for ( let i = 0; i < m.vertexCount; i ++ ) {

		for ( let j = 0; j < 3; j ++, o += 4 ) dv.setFloat32( o, m.positions[ i * 3 + j ], true );
		for ( let j = 0; j < 3; j ++, o += 4 ) dv.setFloat32( o, m.normals[ i * 3 + j ], true );
		if ( hasUV ) {

			dv.setFloat32( o, m.uvs[ i * 2 ], true );
			dv.setFloat32( o + 4, m.uvs[ i * 2 + 1 ], true );
			o += 8;

		}

		out.set( colors.subarray( i * 4, i * 4 + 4 ), o );
		o += 4;

	}

	for ( let t = 0; t < m.triangleCount; t ++ ) {

		out[ o ++ ] = 3;
		for ( let j = 0; j < 3; j ++, o += 4 ) dv.setInt32( o, m.triangles[ t * 3 + j ], true );

	}

	const files = [ { name: `${ baseName }.ply`, data: out } ];
	if ( hasUV ) files.push( { name: texName, data: data.textures[ mainTex ].png } );
	return { files, warnings };

}
