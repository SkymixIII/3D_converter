import { zipSync } from 'fflate';

/**
 * 3MF (impression 3D) avec l'extension « Materials & Properties » :
 * couleurs de base + textures 2D (texture2d / texture2dgroup).
 * Les données sont écrites en Z vers le haut (convention 3MF) : passer
 * extractScene(…, { zUp: true }).
 */
export function write3MF( data, baseName ) {

	const esc = ( s ) => String( s ).replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( /"/g, '&quot;' );
	const f = ( x ) => +x.toFixed( 6 );
	const hex = ( c, a = 1 ) => '#' + [ ...c, a ].map( ( x ) => Math.round( Math.min( 1, Math.max( 0, x ) ) * 255 ).toString( 16 ).padStart( 2, '0' ) ).join( '' ).toUpperCase();

	let nextId = 1;
	const resources = [];
	const items = [];
	const files = {};
	const rels = [];

	// matériaux de base (couleurs)
	const baseId = nextId ++;
	resources.push( `  <basematerials id="${ baseId }">\n${ data.materials.map( ( m ) => `   <base name="${ esc( m.name ) }" displaycolor="${ hex( m.color, m.opacity ) }"/>` ).join( '\n' ) }\n  </basematerials>` );

	// textures : une ressource texture2d par image utilisée en couleur de base
	const texture2dIds = new Map();
	data.materials.forEach( ( m ) => {

		const t = data.textures[ m.map ];
		if ( m.map < 0 || ! t || ! t.png || texture2dIds.has( m.map ) ) return;
		const id = nextId ++;
		const path = `/3D/Textures/${ t.name }`;
		files[ path.slice( 1 ) ] = t.png;
		rels.push( `<Relationship Target="${ esc( path ) }" Id="rel-tex-${ id }" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dtexture"/>` );
		resources.push( `  <m:texture2d id="${ id }" path="${ esc( path ) }" contenttype="image/png" tilestyleu="wrap" tilestylev="wrap" filter="auto"/>` );
		texture2dIds.set( m.map, id );

	} );

	for ( const mesh of data.meshes ) {

		const n = mesh.positions.length / 3;
		const verts = [];
		for ( let i = 0; i < n; i ++ ) verts.push( `     <vertex x="${ f( mesh.positions[ i * 3 ] ) }" y="${ f( mesh.positions[ i * 3 + 1 ] ) }" z="${ f( mesh.positions[ i * 3 + 2 ] ) }"/>` );

		const tris = [];
		for ( const g of mesh.groups ) {

			const m = data.materials[ g.material ];
			const texId = mesh.uvs ? texture2dIds.get( m.map ) : undefined;

			if ( texId !== undefined ) {

				// un groupe de coordonnées de texture par (maillage, texture)
				const groupId = nextId ++;
				const coords = [];
				const remap = new Map();
				const uvIndex = ( k ) => {

					if ( ! remap.has( k ) ) {

						remap.set( k, coords.length );
						coords.push( `   <m:tex2coord u="${ f( mesh.uvs[ k * 2 ] ) }" v="${ f( mesh.uvs[ k * 2 + 1 ] ) }"/>` );

					}

					return remap.get( k );

				};

				for ( let i = 0; i < g.indices.length; i += 3 ) {

					const [ a, b, c ] = [ g.indices[ i ], g.indices[ i + 1 ], g.indices[ i + 2 ] ];
					tris.push( `     <triangle v1="${ a }" v2="${ b }" v3="${ c }" pid="${ groupId }" p1="${ uvIndex( a ) }" p2="${ uvIndex( b ) }" p3="${ uvIndex( c ) }"/>` );

				}

				resources.push( `  <m:texture2dgroup id="${ groupId }" texid="${ texId }">\n${ coords.join( '\n' ) }\n  </m:texture2dgroup>` );

			} else {

				for ( let i = 0; i < g.indices.length; i += 3 ) {

					tris.push( `     <triangle v1="${ g.indices[ i ] }" v2="${ g.indices[ i + 1 ] }" v3="${ g.indices[ i + 2 ] }" pid="${ baseId }" p1="${ g.material }"/>` );

				}

			}

		}

		const objectId = nextId ++;
		resources.push( `  <object id="${ objectId }" name="${ esc( mesh.name ) }" type="model" pid="${ baseId }" pindex="${ mesh.groups[ 0 ].material }">
   <mesh>
    <vertices>
${ verts.join( '\n' ) }
    </vertices>
    <triangles>
${ tris.join( '\n' ) }
    </triangles>
   </mesh>
  </object>` );
		items.push( `  <item objectid="${ objectId }"/>` );

	}

	const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="fr-FR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">
 <metadata name="Application">3D Converter</metadata>
 <metadata name="Title">${ esc( baseName ) }</metadata>
 <resources>
${ resources.join( '\n' ) }
 </resources>
 <build>
${ items.join( '\n' ) }
 </build>
</model>
`;

	const enc = new TextEncoder();
	files[ '[Content_Types].xml' ] = enc.encode( `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="png" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodeltexture"/>
</Types>
` );
	files[ '_rels/.rels' ] = enc.encode( `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
` );
	if ( rels.length ) files[ '3D/_rels/3dmodel.model.rels' ] = enc.encode( `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 ${ rels.join( '\n ' ) }
</Relationships>
` );
	files[ '3D/3dmodel.model' ] = enc.encode( model );

	return [ { name: `${ baseName }.3mf`, data: zipSync( files, { level: 6 } ) } ];

}
