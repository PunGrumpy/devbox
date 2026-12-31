import {
  AdditiveBlending,
  Color,
  CustomBlending,
  DataTexture,
  MeshDepthMaterial,
  MeshLambertMaterial,
  MultiplyBlending,
  OneFactor,
  RGBADepthPacking,
  ShaderMaterial,
  ShadowMaterial,
  Vector2,
  ZeroFactor,
} from "three";
import type { Texture, WebGLProgramParametersWithUniforms } from "three";

type Kind = "crowd" | "cut" | "glass" | "ground" | "still";

const LINEAR = `
vec3 toLinear(vec3 ink) {
  return mix(ink / 12.92, pow((ink + 0.055) / 1.055, vec3(2.4)), step(0.04045, ink));
}`;

const CROWD = "attribute vec4 iInk; varying float vHere;";
const CELL = "attribute vec4 iCell;";

const before = {
  crowd: `attribute vec4 aDay; attribute vec4 aNight; ${CROWD}`,
  cut: `attribute vec4 aDay; attribute vec4 aNight; ${CROWD} ${CELL}`,
  glass: "attribute vec4 aDay; attribute vec4 aNight; varying float vSolid;",
  ground: "uniform float uTile;",
  still: "attribute vec4 aDay; attribute vec4 aNight;",
} satisfies Record<Kind, string>;

const INK = `
  vInk = mix(toLinear(aDay.rgb), toLinear(aNight.rgb), uNight);
  vGlow = aNight.a > 0.495 ? (aNight.a - 0.5) * 2.0 : aNight.a / 0.49 * uNight;`;

const TINTED = `${INK}
  vInk *= mix(vec3(1.0), iInk.rgb, aDay.a);
  vHere = iInk.a;`;

const ink = {
  crowd: TINTED,
  cut: TINTED,
  glass: `${INK} vSolid = aDay.a;`,
  ground: "vInk = vec3(1.0); vGlow = 0.0;",
  still: INK,
} satisfies Record<Kind, string>;

const uvs = {
  crowd: "#include <uv_vertex>",
  cut: "vMapUv = mix(iCell.xy, iCell.zw, uv);",
  glass: "#include <uv_vertex>",
  ground: "vMapUv = (modelMatrix * vec4(position, 1.0)).xz / uTile;",
  still: "#include <uv_vertex>",
} satisfies Record<Kind, string>;

const isOneOfMany = (kind: Kind) => kind === "crowd" || kind === "cut";

const GHOST = `
  float here = vHere > 1.5 ? (vHere - 2.0) * 0.5 : vHere;
  if (vHere > 1.5) {
    float grey = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
    diffuseColor.rgb = mix(vec3(0.5, 0.54, 0.7), grey * vec3(0.95, 1.0, 1.25), 0.62) * mix(0.62, 1.0, uNight);
  }
  if (here < 0.02) discard;
  diffuseColor.a *= here;`;

const RIM = `
  float edge = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.4);
  outgoingLight += uRimInk * edge * (0.35 + 0.65 * clamp(vFace.y + 0.4, 0.0, 1.0)) * uRim * 0.55;`;

const SHEEN = `
  float sheen = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.0);
  diffuseColor.a *= clamp(vSolid + sheen * 0.3, 0.0, 1.0);
  if (diffuseColor.a < 0.02) discard;`;

const written = (
  shader: WebGLProgramParametersWithUniforms,
  kind: Kind,
  uniforms: Record<string, { value: unknown }>
) => {
  const many = isOneOfMany(kind);

  Object.assign(shader.uniforms, uniforms);

  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
      uniform float uNight; varying vec3 vInk; varying float vGlow; varying vec3 vAt; varying vec3 vFace;
      ${before[kind]} ${LINEAR}`
    )
    .replace("#include <uv_vertex>", uvs[kind])
    .replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>
      vec4 stands = vec4(transformed, 1.0); vec3 faces = objectNormal;
      #ifdef USE_INSTANCING
        stands = instanceMatrix * stands; faces = mat3(instanceMatrix) * faces;
      #endif
      vAt = (modelMatrix * stands).xyz; vFace = normalize(mat3(modelMatrix) * faces);
      ${ink[kind]}`
    );

  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
      uniform float uNight; uniform sampler2D uLamp; uniform vec2 uLampFrom; uniform vec2 uLampSize;
      uniform float uLampPower; uniform float uRim; uniform vec3 uRimInk;
      varying vec3 vInk; varying float vGlow; varying vec3 vAt; varying vec3 vFace;
      ${kind === "glass" ? "varying float vSolid;" : ""} ${many ? "varying float vHere;" : ""} ${kind === "ground" ? "uniform sampler2D uDark;" : ""}`
    )
    .replace(
      "#include <map_fragment>",
      kind === "ground"
        ? "diffuseColor *= mix(texture2D(map, vMapUv), texture2D(uDark, vMapUv), uNight);"
        : "#include <map_fragment>"
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      diffuseColor.rgb *= vInk; ${kind === "crowd" ? GHOST : ""}`
    )
    .replace(
      "#include <alphatest_fragment>",
      `#include <alphatest_fragment>
      ${kind === "cut" ? GHOST : ""}`
    )
    .replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * vGlow;`
    )
    .replace(
      "#include <opaque_fragment>",
      `vec3 lamp = texture2D(uLamp, (vAt.xz + vFace.xz * 0.55 - uLampFrom) / uLampSize).rgb;
      lamp *= lamp * 2.1;
      float low = 1.0 - smoothstep(1.7, 3.1, vAt.y);
      float face = 0.62 + 0.38 * abs(vFace.y) + 0.12 * vFace.z;
      outgoingLight += diffuseColor.rgb * lamp * low * face * uLampPower;
      ${many ? RIM : ""} ${kind === "glass" ? SHEEN : ""}
      float most = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
      if (most > 0.62) outgoingLight *= (0.62 + 0.4 * (1.0 - exp((0.62 - most) / 0.4))) / most;
      #include <opaque_fragment>`
    );
};

const darkOf = () => {
  const dark = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);

  dark.needsUpdate = true;

  return dark;
};

/**
 * What all of one town is made of: flat colours under one light with a shadow, and the warm light of
 * the bulbs read from a picture of the ground, so that a hundred bulbs cost as much as one. The
 * materials share their `uniforms`, so night falls on everything at once, and near a lamp a colour stays
 * that colour and does not burn to white.
 *
 * `half` is half the size of the town, for the dark on the page under it. On that page a shadow fades soon after
 * the town ends, or the edge of the picture would cut off that of a tall thing. `crowd` is for people and what
 * they carry: each has a tint and may be faint, and the samples of a pixel take that share, so nothing has
 * to be sorted. One that is more than 2 there is a grey ghost. Neither makes what is behind it any clearer,
 * or the page would shine through at each edge. `cut` is the same with a picture cut out of the signs, and
 * `print` is one that lies on the ground. `glass` is what one sees through, and shines where it is seen
 * from the side.
 */
export const createMaterials = (map: Texture) => {
  const none: Texture = darkOf();

  const uniforms = {
    uLamp: { value: none },
    uLampFrom: { value: new Vector2() },
    uLampPower: { value: 0 },
    uLampSize: { value: new Vector2(1, 1) },
    uNight: { value: 0 },
    uRim: { value: 0 },
    uRimInk: { value: new Color(1, 1, 1) },
  };

  const half = new Vector2(1, 1);

  const made: { readonly dispose: () => void }[] = [none];

  const keep = <Kept extends { readonly dispose: () => void }>(kept: Kept) => {
    made.push(kept);

    return kept;
  };

  const lit = (
    kind: Kind,
    {
      isPrint = false,
      more = {},
    }: {
      readonly isPrint?: boolean;
      readonly more?: Record<string, { value: unknown }>;
    } = {}
  ) => {
    const material = keep(new MeshLambertMaterial({ map }));

    material.alphaToCoverage = isOneOfMany(kind) && !isPrint;
    material.alphaTest = kind === "cut" && !isPrint ? 0.5 : 0;
    material.transparent = isPrint || kind === "glass";
    material.depthWrite = !material.transparent;

    if (material.alphaToCoverage) {
      material.blending = CustomBlending;
      material.blendSrc = OneFactor;
      material.blendDst = ZeroFactor;
      material.blendSrcAlpha = OneFactor;
      material.blendDstAlpha = OneFactor;
    }

    material.onBeforeCompile = (shader) => {
      written(shader, kind, { ...uniforms, ...more });
    };

    material.customProgramCacheKey = () => `town:${kind}`;

    return material;
  };

  const depth = keep(new MeshDepthMaterial({ depthPacking: RGBADepthPacking }));

  depth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${CROWD}`)
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvHere = iInk.a;"
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vHere;")
      .replace(
        "#include <clipping_planes_fragment>",
        "#include <clipping_planes_fragment>\nif (vHere < 0.7 || vHere > 1.5) discard;"
      );
  };

  const page = keep(new ShadowMaterial({ depthWrite: false }));

  page.onBeforeCompile = (shader) => {
    shader.uniforms.uHalf = { value: half };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform vec2 uHalf; varying vec2 vPast;"
      )
      .replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\nvPast = (modelMatrix * vec4(position, 1.0)).xz - uHalf;"
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform vec2 uHalf; varying vec2 vPast;"
      )
      .replace(
        "opacity * (",
        "opacity * (1.0 - smoothstep(1.4, 3.2, length(max(abs(vPast) - uHalf, 0.0)))) * ("
      );
  };

  return {
    depth,
    half,
    page,
    uniforms,
    blob: keep(
      new ShaderMaterial({
        blending: MultiplyBlending,
        depthWrite: false,
        fragmentShader: `varying vec2 vAt; varying float vPower;
          void main() {
            float near = clamp(1.0 - length(vAt), 0.0, 1.0);
            float dark = smoothstep(0.0, 0.75, near) * vPower;
            gl_FragColor = vec4(mix(vec3(1.0), vec3(0.16, 0.13, 0.3), dark), 1.0);
          }`,
        premultipliedAlpha: true,
        transparent: true,
        vertexShader: `attribute vec4 iInk; varying vec2 vAt; varying float vPower;
          void main() {
            vAt = position.xz; vPower = iInk.a;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }`,
      })
    ),
    crowd: lit("crowd"),
    cut: lit("cut"),
    dispose: () => {
      for (const each of made) {
        each.dispose();
      }
    },
    glass: lit("glass"),
    ground: (tile: number) => {
      const dark = { value: none };

      const material = lit("ground", {
        more: { uDark: dark, uTile: { value: tile } },
      });

      let worn: readonly Texture[] = [];

      const wear = ([day = none, late = none]: readonly Texture[]) => {
        for (const texture of worn) {
          texture.dispose();
        }

        worn = [day, late];
        material.map = day;
        dark.value = late;
      };

      made.push({
        dispose: () => {
          wear([]);
        },
      });

      return { material, wear };
    },
    halo: keep(
      new ShaderMaterial({
        blending: AdditiveBlending,
        depthWrite: false,
        fragmentShader: `varying vec2 vAt; varying vec4 vInk;
          void main() {
            float near = clamp(1.0 - length(vAt), 0.0, 1.0);
            float light = near * near * near * vInk.a;
            if (light < 0.003) discard;
            gl_FragColor = vec4(vInk.rgb * light, light);
            #include <colorspace_fragment>
          }`,
        transparent: true,
        uniforms: { uNight: uniforms.uNight },
        vertexShader: `attribute vec4 iAt; attribute vec4 iInk;
          uniform float uNight; varying vec2 vAt; varying vec4 vInk;
          void main() {
            vAt = position.xy * 2.0;
            vInk = vec4(iInk.rgb, iInk.a > 1.5 ? (iInk.a - 2.0) * mix(0.35, 1.0, uNight) : iInk.a * uNight);
            vec4 seen = modelViewMatrix * vec4(iAt.xyz, 1.0);
            seen.xy += position.xy * iAt.w;
            seen.z += 0.06;
            gl_Position = projectionMatrix * seen;
          }`,
      })
    ),
    spill: keep(
      new ShaderMaterial({
        depthWrite: false,
        fragmentShader: `uniform float uNight; uniform vec2 uHalf; varying vec2 vAt;
          float past(vec2 at, vec2 wide, float soft) {
            vec2 off = max(abs(at) - wide, 0.0) / soft;
            float near = clamp(1.0 - length(off), 0.0, 1.0);
            return near * near * (3.0 - 2.0 * near);
          }
          void main() {
            float dark = past(vAt - vec2(0.3, 0.3), uHalf - 0.9, 2.4) * mix(0.62, 0.9, uNight);
            if (dark < 0.004) discard;
            gl_FragColor = vec4(mix(vec3(0.3, 0.28, 0.27), vec3(0.012), uNight), dark);
          }`,
        transparent: true,
        uniforms: {
          uHalf: { value: half },
          uNight: uniforms.uNight,
        },
        vertexShader: `varying vec2 vAt;
          void main() {
            vec4 stands = modelMatrix * vec4(position, 1.0);
            vAt = stands.xz - modelMatrix[3].xz;
            gl_Position = projectionMatrix * viewMatrix * stands;
          }`,
      })
    ),
    print: lit("cut", { isPrint: true }),
    still: lit("still"),
  };
};

export type Materials = ReturnType<typeof createMaterials>;
