import { ShaderChunk } from 'three';

// ===========================================================================
// Dual quaternion skinning for every skinned mesh (heroes, Kingpin and their shadows).
// three.js blends bone matrices, which shrinks the skin toward the joint: overhead arms tore
// at the shoulder and deeply bent knees went flat. Blending rigid motions instead keeps the
// volume. Import once, before any material is compiled.
//
// Bones may carry one uniform scale each (the models are authored in different units).
// ===========================================================================

ShaderChunk.skinning_pars_vertex = ShaderChunk.skinning_pars_vertex.replace(/#endif\s*$/, /* glsl */`
	attribute float linearSkin;

	vec4 quatFromBasis( const in mat3 m ) {

		float t = m[ 0 ][ 0 ] + m[ 1 ][ 1 ] + m[ 2 ][ 2 ];
		if ( t > 0.0 ) return normalize( vec4( m[ 1 ][ 2 ] - m[ 2 ][ 1 ], m[ 2 ][ 0 ] - m[ 0 ][ 2 ], m[ 0 ][ 1 ] - m[ 1 ][ 0 ], 1.0 + t ) );
		if ( m[ 0 ][ 0 ] > m[ 1 ][ 1 ] && m[ 0 ][ 0 ] > m[ 2 ][ 2 ] )
			return normalize( vec4( 1.0 + m[ 0 ][ 0 ] - m[ 1 ][ 1 ] - m[ 2 ][ 2 ], m[ 0 ][ 1 ] + m[ 1 ][ 0 ], m[ 2 ][ 0 ] + m[ 0 ][ 2 ], m[ 1 ][ 2 ] - m[ 2 ][ 1 ] ) );
		if ( m[ 1 ][ 1 ] > m[ 2 ][ 2 ] )
			return normalize( vec4( m[ 0 ][ 1 ] + m[ 1 ][ 0 ], 1.0 + m[ 1 ][ 1 ] - m[ 0 ][ 0 ] - m[ 2 ][ 2 ], m[ 1 ][ 2 ] + m[ 2 ][ 1 ], m[ 2 ][ 0 ] - m[ 0 ][ 2 ] ) );
		return normalize( vec4( m[ 2 ][ 0 ] + m[ 0 ][ 2 ], m[ 1 ][ 2 ] + m[ 2 ][ 1 ], 1.0 + m[ 2 ][ 2 ] - m[ 0 ][ 0 ] - m[ 1 ][ 1 ], m[ 0 ][ 1 ] - m[ 1 ][ 0 ] ) );

	}

	// adds one bone to the blend: rotation, translation (the dual part, pre-scaled by 2) and scale + weight
	void addBone( const in float index, const in float w, inout vec4 real, inout vec4 dual, inout vec2 size ) {

		if ( w <= 0.0 ) return;
		mat4 m = getBoneMatrix( index );
		float s = length( m[ 0 ].xyz );
		vec4 q = quatFromBasis( mat3( m ) / s );
		if ( dot( real, q ) < 0.0 ) q = - q; // the short way round
		vec3 t = m[ 3 ].xyz;
		real += w * q;
		dual += w * vec4( t * q.w + cross( t, q.xyz ), - dot( t, q.xyz ) );
		size += w * vec2( s, 1.0 );

	}

	mat4 blendBones( const in vec4 index, const in vec4 weight ) {

		// Fast path for rigid single-bone vertices (skips 4x quatFromBasis + dual-quat blend)
		if ( weight.y <= 0.0 && weight.z <= 0.0 && weight.w <= 0.0 ) return getBoneMatrix( index.x );
		vec4 q = vec4( 0.0 ), d = vec4( 0.0 );
		vec2 size = vec2( 0.0 );
		addBone( index.x, weight.x, q, d, size );
		addBone( index.y, weight.y, q, d, size );
		addBone( index.z, weight.z, q, d, size );
		addBone( index.w, weight.w, q, d, size );
		if ( size.y <= 0.0 ) return getBoneMatrix( index.x );
		float invL = inversesqrt( dot( q, q ) );
		q *= invL; d *= invL;
		vec3 t = d.xyz * q.w - q.xyz * d.w + cross( q.xyz, d.xyz );
		vec3 q2 = q.xyz * 2.0;
		vec3 xx = q.xyz * q2.x, yy = q.xyz * q2.y, ww = q.w * q2;
		float zz = q.z * q2.z, s = size.x / size.y;
		return mat4(
			vec4( 1.0 - yy.y - zz, xx.y + ww.z, xx.z - ww.y, 0.0 ) * s,
			vec4( xx.y - ww.z, 1.0 - xx.x - zz, yy.z + ww.x, 0.0 ) * s,
			vec4( xx.z + ww.y, yy.z - ww.x, 1.0 - xx.x - yy.y, 0.0 ) * s,
			vec4( t, 1.0 )
		);

	}

#endif
`);

ShaderChunk.skinbase_vertex = /* glsl */`
#ifdef USE_SKINNING

	mat4 skinBone = blendBones( skinIndex, skinWeight );
	if ( linearSkin > 0.0 && skinWeight.x < 0.99999 ) {
		mat4 linearBone = getBoneMatrix( skinIndex.x ) * skinWeight.x
			+ getBoneMatrix( skinIndex.y ) * skinWeight.y
			+ getBoneMatrix( skinIndex.z ) * skinWeight.z
			+ getBoneMatrix( skinIndex.w ) * skinWeight.w;
		skinBone += ( linearBone - skinBone ) * linearSkin;
	}

#endif
`;

ShaderChunk.skinnormal_vertex = /* glsl */`
#ifdef USE_SKINNING

	objectNormal = ( bindMatrixInverse * ( skinBone * ( bindMatrix * vec4( objectNormal, 0.0 ) ) ) ).xyz;

	#ifdef USE_TANGENT

		objectTangent = ( bindMatrixInverse * ( skinBone * ( bindMatrix * vec4( objectTangent, 0.0 ) ) ) ).xyz;

	#endif

#endif
`;

ShaderChunk.skinning_vertex = /* glsl */`
#ifdef USE_SKINNING

	transformed = ( bindMatrixInverse * ( skinBone * ( bindMatrix * vec4( transformed, 1.0 ) ) ) ).xyz;

#endif
`;
