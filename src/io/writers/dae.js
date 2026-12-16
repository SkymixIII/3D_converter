/**
 * Collada 1.4.1 (.dae) + textures PNG à côté du fichier.
 */
export function writeDAE( data, baseName ) {

	const esc = ( s ) => String( s ).replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' ).replace( /"/g, '&quot;' );
	const f = ( x ) => +x.toFixed( 6 );
	const arr = ( a ) => Array.from( a, f ).join( ' ' );
	const rgba = ( c, a = 1 ) => `${ f( c[ 0 ] ) } ${ f( c[ 1 ] ) } ${ f( c[ 2 ] ) } ${ f( a ) }`;

	const images = [];
	const effects = [];
	const materials = [];
	const geometries = [];
	const nodes = [];

	data.textures.forEach( ( t, i ) => {

		if ( t.png ) images.push( `    <image id="image-${ i }" name="${ esc( t.name ) }"><init_from>${ esc( t.name ) }</init_from></image>` );

	} );

	data.materials.forEach( ( m, i ) => {

		const params = [];
		const usedTex = new Set();
		const texRef = ( ti ) => {

			if ( ti < 0 || ! data.textures[ ti ].png ) return null;
			if ( ! usedTex.has( ti ) ) {

				usedTex.add( ti );
				params.push(
					`        <newparam sid="image-${ ti }-surface"><surface type="2D"><init_from>image-${ ti }</init_from></surface></newparam>`,
					`        <newparam sid="image-${ ti }-sampler"><sampler2D><source>image-${ ti }-surface</source></sampler2D></newparam>`,
				);

			}

			return `<texture texture="image-${ ti }-sampler" texcoord="UVMap"/>`;

		};

		const diffuse = texRef( m.map ) || `<color sid="diffuse">${ rgba( m.color ) }</color>`;
		const emission = texRef( m.emissiveMap ) || `<color sid="emission">${ rgba( m.emissive ) }</color>`;
		const bump = texRef( m.normalMap );
		const shader = m.unlit ? 'lambert' : 'phong';
		const specular = m.unlit ? '' : `
            <specular><color sid="specular">${ rgba( m.specular ) }</color></specular>
            <shininess><float sid="shininess">${ f( m.shininess ) }</float></shininess>`;

		effects.push( `    <effect id="effect-${ i }">
      <profile_COMMON>
${ params.join( '\n' ) }
        <technique sid="common">
          <${ shader }>
            <emission>${ emission }</emission>
            <diffuse>${ diffuse }</diffuse>${ specular }
            <transparent opaque="A_ONE"><color>1 1 1 ${ f( m.opacity ) }</color></transparent>
            <transparency><float>1</float></transparency>
          </${ shader }>${ bump ? `
          <extra><technique profile="FCOLLADA"><bump>${ bump }</bump></technique></extra>` : '' }
        </technique>
      </profile_COMMON>${ m.doubleSided ? `
      <extra><technique profile="GOOGLEEARTH"><double_sided>1</double_sided></technique></extra>` : '' }
    </effect>` );
		materials.push( `    <material id="material-${ i }" name="${ esc( m.name ) }"><instance_effect url="#effect-${ i }"/></material>` );

	} );

	data.meshes.forEach( ( mesh, i ) => {

		const id = `geom-${ i }`;
		const n = mesh.positions.length / 3;
		const sources = [
			`        <source id="${ id }-pos"><float_array id="${ id }-pos-array" count="${ n * 3 }">${ arr( mesh.positions ) }</float_array>
          <technique_common><accessor source="#${ id }-pos-array" count="${ n }" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>`,
			`        <source id="${ id }-nrm"><float_array id="${ id }-nrm-array" count="${ n * 3 }">${ arr( mesh.normals ) }</float_array>
          <technique_common><accessor source="#${ id }-nrm-array" count="${ n }" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>`,
		];
		const inputs = [ `<input semantic="VERTEX" source="#${ id }-vtx" offset="0"/>`, `<input semantic="NORMAL" source="#${ id }-nrm" offset="0"/>` ];

		if ( mesh.uvs ) {

			sources.push( `        <source id="${ id }-uv"><float_array id="${ id }-uv-array" count="${ n * 2 }">${ arr( mesh.uvs ) }</float_array>
          <technique_common><accessor source="#${ id }-uv-array" count="${ n }" stride="2"><param name="S" type="float"/><param name="T" type="float"/></accessor></technique_common></source>` );
			inputs.push( `<input semantic="TEXCOORD" source="#${ id }-uv" offset="0" set="0"/>` );

		}

		if ( mesh.colors ) {

			sources.push( `        <source id="${ id }-col"><float_array id="${ id }-col-array" count="${ n * 3 }">${ arr( mesh.colors ) }</float_array>
          <technique_common><accessor source="#${ id }-col-array" count="${ n }" stride="3"><param name="R" type="float"/><param name="G" type="float"/><param name="B" type="float"/></accessor></technique_common></source>` );
			inputs.push( `<input semantic="COLOR" source="#${ id }-col" offset="0"/>` );

		}

		const tris = mesh.groups.map( ( g ) => `        <triangles material="mat-${ g.material }" count="${ g.indices.length / 3 }">
          ${ inputs.join( '\n          ' ) }
          <p>${ g.indices.join( ' ' ) }</p>
        </triangles>` );

		geometries.push( `    <geometry id="${ id }" name="${ esc( mesh.name ) }">
      <mesh>
${ sources.join( '\n' ) }
        <vertices id="${ id }-vtx"><input semantic="POSITION" source="#${ id }-pos"/></vertices>
${ tris.join( '\n' ) }
      </mesh>
    </geometry>` );

		const binds = mesh.groups.map( ( g ) => `            <instance_material symbol="mat-${ g.material }" target="#material-${ g.material }"><bind_vertex_input semantic="UVMap" input_semantic="TEXCOORD" input_set="0"/></instance_material>` );
		nodes.push( `      <node id="node-${ i }" name="${ esc( mesh.name ) }" type="NODE">
        <instance_geometry url="#${ id }" name="${ esc( mesh.name ) }">
          <bind_material><technique_common>
${ binds.join( '\n' ) }
          </technique_common></bind_material>
        </instance_geometry>
      </node>` );

	} );

	const xml = `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <contributor><authoring_tool>3D Converter</authoring_tool></contributor>
    <created>${ new Date().toISOString() }</created>
    <modified>${ new Date().toISOString() }</modified>
    <unit name="meter" meter="1"/>
    <up_axis>Y_UP</up_axis>
  </asset>
  <library_images>
${ images.join( '\n' ) }
  </library_images>
  <library_effects>
${ effects.join( '\n' ) }
  </library_effects>
  <library_materials>
${ materials.join( '\n' ) }
  </library_materials>
  <library_geometries>
${ geometries.join( '\n' ) }
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="scene" name="${ esc( baseName ) }">
${ nodes.join( '\n' ) }
    </visual_scene>
  </library_visual_scenes>
  <scene><instance_visual_scene url="#scene"/></scene>
</COLLADA>
`;

	return [
		{ name: `${ baseName }.dae`, data: new TextEncoder().encode( xml ) },
		...data.textures.filter( ( t ) => t.png ).map( ( t ) => ( { name: t.name, data: t.png } ) ),
	];

}
