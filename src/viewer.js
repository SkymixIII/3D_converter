import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { textureKey } from './io/sceneData.js';

/** Vue 3D autonome : rendu à la demande, cadrage automatique, animations. */
export class Viewer extends EventTarget {

	constructor( container ) {

		super();
		this.container = container;
		this.renderer = new THREE.WebGLRenderer( { antialias: true, preserveDrawingBuffer: true } );
		this.renderer.setPixelRatio( Math.min( window.devicePixelRatio, 2 ) );
		this.renderer.toneMapping = THREE.NeutralToneMapping;
		container.appendChild( this.renderer.domElement );

		this.scene = new THREE.Scene();
		this.scene.background = new THREE.Color( 0x1d2128 );
		const pmrem = new THREE.PMREMGenerator( this.renderer );
		this.scene.environment = pmrem.fromScene( new RoomEnvironment(), 0.04 ).texture;
		this.scene.environmentIntensity = 0.9;

		this.scene.add( new THREE.HemisphereLight( 0xffffff, 0x444455, 0.6 ) );
		const sun = new THREE.DirectionalLight( 0xffffff, 1.6 );
		sun.position.set( 3, 5, 4 );
		this.scene.add( sun );

		this.grid = new THREE.GridHelper( 10, 20, 0x4a5160, 0x323844 );
		this.grid.material.transparent = true;
		this.grid.material.opacity = 0.6;
		this.scene.add( this.grid );

		this.camera = new THREE.PerspectiveCamera( 45, 1, 0.01, 1000 );
		this.camera.position.set( 2, 1.5, 3 );
		this.controls = new OrbitControls( this.camera, this.renderer.domElement );
		this.controls.enableDamping = true;
		this.controls.addEventListener( 'change', () => {

			this.dirty = true;
			if ( ! this._silent ) this.dispatchEvent( new Event( 'camerachange' ) );

		} );

		this.timer = new THREE.Timer();
		this.mixer = null;
		this.model = null;
		this.dirty = true;
		this.wireframe = false;

		new ResizeObserver( () => this.resize() ).observe( container );
		this.resize();
		this.renderer.setAnimationLoop( () => this.tick() );

	}

	resize() {

		const w = this.container.clientWidth || 1;
		const h = this.container.clientHeight || 1;
		this.renderer.setSize( w, h );
		this.camera.aspect = w / h;
		this.camera.updateProjectionMatrix();
		this.dirty = true;

	}

	tick() {

		this.timer.update();
		const dt = this.timer.getDelta();
		const moving = this.controls.update();
		if ( this.mixer ) {

			this.mixer.update( dt );
			this.dirty = true;

		}

		if ( this.dirty || moving ) this.render();

	}

	render() {

		this.renderer.render( this.scene, this.camera );
		this.dirty = false;

	}

	setModel( object, animations = [] ) {

		this.clear();
		this.model = object;
		this.scene.add( object );
		this.setWireframe( this.wireframe );

		if ( animations.length ) {

			this.mixer = new THREE.AnimationMixer( object );
			this.mixer.clipAction( animations[ 0 ] ).play();

		}

		this.frame();

	}

	/** Cadre la caméra sur le modèle et pose la grille sous ses pieds. */
	frame( box = null ) {

		if ( ! this.model ) return;
		box = box || new THREE.Box3().setFromObject( this.model );
		if ( box.isEmpty() ) return;
		const size = box.getSize( new THREE.Vector3() );
		const center = box.getCenter( new THREE.Vector3() );
		const radius = Math.max( size.length() / 2, 1e-6 );

		const dist = radius / Math.sin( THREE.MathUtils.degToRad( this.camera.fov / 2 ) ) * 1.05;
		const dir = new THREE.Vector3( 0.9, 0.55, 1.2 ).normalize();
		this.camera.near = dist / 1000;
		this.camera.far = dist * 100;
		this.camera.position.copy( center ).addScaledVector( dir, dist );
		this.camera.updateProjectionMatrix();
		this.controls.target.copy( center );

		const gridSize = Math.pow( 10, Math.ceil( Math.log10( radius * 4 ) ) );
		this.grid.scale.setScalar( gridSize / 10 );
		this.grid.position.set( center.x, box.min.y, center.z );

		this._silent = true;
		this.controls.update();
		this._silent = false;
		this.dirty = true;

	}

	copyCameraFrom( other ) {

		this.camera.position.copy( other.camera.position );
		this.camera.quaternion.copy( other.camera.quaternion );
		this.camera.near = other.camera.near;
		this.camera.far = other.camera.far;
		this.camera.updateProjectionMatrix();
		this.controls.target.copy( other.controls.target );
		this.grid.position.copy( other.grid.position );
		this.grid.scale.copy( other.grid.scale );
		this._silent = true;
		this.controls.update();
		this._silent = false;
		this.dirty = true;

	}

	setWireframe( on ) {

		this.wireframe = on;
		if ( this.model ) this.model.traverse( ( o ) => {

			if ( ! o.material ) return;
			( Array.isArray( o.material ) ? o.material : [ o.material ] ).forEach( ( m ) => {

				if ( 'wireframe' in m ) m.wireframe = on;

			} );

		} );
		this.dirty = true;

	}

	clear() {

		if ( this.mixer ) {

			this.mixer.stopAllAction();
			this.mixer = null;

		}

		if ( this.model ) {

			this.scene.remove( this.model );
			disposeObject( this.model );
			this.model = null;

		}

		this.dirty = true;

	}

}

export function disposeObject( root ) {

	root.traverse( ( o ) => {

		if ( o.geometry ) o.geometry.dispose();
		if ( o.material ) ( Array.isArray( o.material ) ? o.material : [ o.material ] ).forEach( ( m ) => {

			for ( const v of Object.values( m ) ) if ( v && v.isTexture ) v.dispose();
			m.dispose();

		} );

	} );

}

/** Statistiques affichées sous chaque vue. */
export function modelStats( root ) {

	let meshes = 0;
	let triangles = 0;
	const materials = new Set();
	const textures = new Map();
	const MAP_SLOTS = [ 'map', 'normalMap', 'emissiveMap', 'alphaMap', 'aoMap', 'roughnessMap', 'metalnessMap', 'bumpMap', 'specularMap', 'lightMap' ];

	root.traverseVisible( ( o ) => {

		if ( ! o.isMesh || ! o.geometry ) return;
		meshes ++;
		const g = o.geometry;
		const count = g.index ? g.index.count : g.attributes.position.count;
		triangles += Math.floor( count / 3 ) * ( o.isInstancedMesh ? o.count : 1 );
		( Array.isArray( o.material ) ? o.material : [ o.material ] ).forEach( ( m ) => {

			if ( ! m ) return;
			materials.add( m );
			for ( const slot of MAP_SLOTS ) {

				const t = m[ slot ];
				if ( t && t.isTexture && t.image ) {

					const key = textureKey( t );
					if ( ! textures.has( key ) ) textures.set( key, { texture: t, slots: new Set() } );
					textures.get( key ).slots.add( slot );

				}

			}

		} );

	} );

	return { meshes, triangles, materials: materials.size, textures: [ ...textures.values() ] };

}
