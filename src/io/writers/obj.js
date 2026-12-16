/**
 * OBJ + MTL + textures PNG.
 * Les UV et normales sont écrites pour chaque sommet ; les matériaux en MTL
 * (Kd/Ks/Ke/Ns/d + extension PBR Pr/Pm) avec map_Kd, norm, map_Ke, map_d.
 */
export function writeOBJ( data, baseName ) {

	const f = ( x ) => +x.toFixed( 6 );
	const lines = [ '# Exporté par 3D Converter', `mtllib ${ baseName }.mtl` ];
	let vOffset = 1;

	for ( const mesh of data.meshes ) {

		const n = mesh.positions.length / 3;
		lines.push( `o ${ mesh.name }` );
		for ( let i = 0; i < n; i ++ ) {

			let line = `v ${ f( mesh.positions[ i * 3 ] ) } ${ f( mesh.positions[ i * 3 + 1 ] ) } ${ f( mesh.positions[ i * 3 + 2 ] ) }`;
			// couleurs de sommets (extension largement reconnue : Blender, MeshLab, ZBrush…)
			if ( mesh.colors ) line += ` ${ f( mesh.colors[ i * 3 ] ) } ${ f( mesh.colors[ i * 3 + 1 ] ) } ${ f( mesh.colors[ i * 3 + 2 ] ) }`;
			lines.push( line );

		}

		if ( mesh.uvs ) for ( let i = 0; i < n; i ++ ) lines.push( `vt ${ f( mesh.uvs[ i * 2 ] ) } ${ f( mesh.uvs[ i * 2 + 1 ] ) }` );
		for ( let i = 0; i < n; i ++ ) lines.push( `vn ${ f( mesh.normals[ i * 3 ] ) } ${ f( mesh.normals[ i * 3 + 1 ] ) } ${ f( mesh.normals[ i * 3 + 2 ] ) }` );

		const ref = mesh.uvs ? ( k ) => `${ k }/${ k }/${ k }` : ( k ) => `${ k }//${ k }`;
		for ( const g of mesh.groups ) {

			lines.push( `usemtl ${ data.materials[ g.material ].name }` );
			for ( let i = 0; i < g.indices.length; i += 3 ) {

				lines.push( `f ${ ref( g.indices[ i ] + vOffset ) } ${ ref( g.indices[ i + 1 ] + vOffset ) } ${ ref( g.indices[ i + 2 ] + vOffset ) }` );

			}

		}

		vOffset += n;

	}

	const mtl = [ '# Exporté par 3D Converter' ];
	const rgb = ( c ) => c.map( ( x ) => f( x ) ).join( ' ' );
	const tex = ( i ) => i >= 0 && data.textures[ i ].png ? data.textures[ i ].name : null;

	for ( const m of data.materials ) {

		mtl.push( '', `newmtl ${ m.name }` );
		mtl.push( `Ka 0 0 0`, `Kd ${ rgb( m.color ) }`, `Ks ${ rgb( m.specular ) }`, `Ke ${ rgb( m.emissive ) }` );
		mtl.push( `Ns ${ f( Math.max( 0, Math.min( 1000, m.shininess ) ) ) }` );
		mtl.push( `d ${ f( m.opacity ) }` );
		mtl.push( `illum ${ m.unlit ? 0 : 2 }` );
		mtl.push( `Pr ${ f( m.roughness ) }`, `Pm ${ f( m.metalness ) }` );
		if ( tex( m.map ) ) mtl.push( `map_Kd ${ tex( m.map ) }` );
		if ( tex( m.normalMap ) ) mtl.push( `norm ${ tex( m.normalMap ) }` );
		if ( tex( m.emissiveMap ) ) mtl.push( `map_Ke ${ tex( m.emissiveMap ) }` );
		if ( tex( m.alphaMap ) ) mtl.push( `map_d ${ tex( m.alphaMap ) }` );

	}

	const enc = new TextEncoder();
	return [
		{ name: `${ baseName }.obj`, data: enc.encode( lines.join( '\n' ) + '\n' ) },
		{ name: `${ baseName }.mtl`, data: enc.encode( mtl.join( '\n' ) + '\n' ) },
		...data.textures.filter( ( t ) => t.png ).map( ( t ) => ( { name: t.name, data: t.png } ) ),
	];

}
