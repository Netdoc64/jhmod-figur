// Rechnen fuer Figurdateien: Matrizen 4 × 4 (spaltenweise, wie glTF und WebGPU) und Drehungen als Quaternion
// [x, y, z, w]. Reine Funktionen ohne Zustand.

export const einheit = () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** aus = a · b. `aus` darf `a` oder `b` sein. */
export function mal(a, b, aus = new Float32Array(16)) {
  const t = new Array(16);
  for (let s = 0; s < 4; s++) {
    for (let z = 0; z < 4; z++) {
      t[s * 4 + z] = a[z] * b[s * 4] + a[4 + z] * b[s * 4 + 1] + a[8 + z] * b[s * 4 + 2] + a[12 + z] * b[s * 4 + 3];
    }
  }
  for (let i = 0; i < 16; i++) aus[i] = t[i];
  return aus;
}

/** Matrix aus Verschiebung, Drehung (Quaternion) und Groesse. */
export function ausTeilen(t, r, s, aus = new Float32Array(16)) {
  const [x, y, z, w] = r;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  aus[0] = (1 - 2 * (yy + zz)) * s[0];
  aus[1] = 2 * (xy + wz) * s[0];
  aus[2] = 2 * (xz - wy) * s[0];
  aus[3] = 0;
  aus[4] = 2 * (xy - wz) * s[1];
  aus[5] = (1 - 2 * (xx + zz)) * s[1];
  aus[6] = 2 * (yz + wx) * s[1];
  aus[7] = 0;
  aus[8] = 2 * (xz + wy) * s[2];
  aus[9] = 2 * (yz - wx) * s[2];
  aus[10] = (1 - 2 * (xx + yy)) * s[2];
  aus[11] = 0;
  aus[12] = t[0];
  aus[13] = t[1];
  aus[14] = t[2];
  aus[15] = 1;
  return aus;
}

/** Quaternion-Produkt a · b (erst b, dann a). */
export function qmal(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export const qgegen = (q) => [-q[0], -q[1], -q[2], q[3]];

export function qnorm(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return l > 1e-9 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : [0, 0, 0, 1];
}

/** Drehung um eine Achse ('x', 'y', 'z') um `winkel` im Bogenmass. */
export function qachse(achse, winkel) {
  const s = Math.sin(winkel / 2);
  const c = Math.cos(winkel / 2);
  return achse === 'x' ? [s, 0, 0, c] : achse === 'y' ? [0, s, 0, c] : [0, 0, s, c];
}

/** Die Drehung in einer Matrix (ihre Groesse wird herausgerechnet). */
export function qausMatrix(m) {
  const l0 = Math.hypot(m[0], m[1], m[2]) || 1;
  const l1 = Math.hypot(m[4], m[5], m[6]) || 1;
  const l2 = Math.hypot(m[8], m[9], m[10]) || 1;
  const a = m[0] / l0, b = m[4] / l1, c = m[8] / l2;
  const d = m[1] / l0, e = m[5] / l1, f = m[9] / l2;
  const g = m[2] / l0, h = m[6] / l1, i = m[10] / l2;
  const spur = a + e + i;
  let q;
  if (spur > 0) {
    const s = Math.sqrt(spur + 1) * 2;
    q = [(h - f) / s, (c - g) / s, (d - b) / s, s / 4];
  } else if (a > e && a > i) {
    const s = Math.sqrt(1 + a - e - i) * 2;
    q = [s / 4, (b + d) / s, (c + g) / s, (h - f) / s];
  } else if (e > i) {
    const s = Math.sqrt(1 + e - a - i) * 2;
    q = [(b + d) / s, s / 4, (f + h) / s, (c - g) / s];
  } else {
    const s = Math.sqrt(1 + i - a - e) * 2;
    q = [(c + g) / s, (f + h) / s, s / 4, (d - b) / s];
  }
  return qnorm(q);
}

/** Punkt mal Matrix: [x, y, z]. */
export function punkt(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

/**
 * Sicht von einem Auge auf der z-Achse, das gegen −z blickt: `halb` ist die halbe Bildhoehe in der Ebene z = 0,
 * `abstand` der Abstand des Auges von dieser Ebene. Tiefe 0 bis 1 (WebGPU).
 */
export function sicht(mitteY, halb, abstand, seiten, nah, fern, aus = new Float32Array(16)) {
  const f = abstand / halb;
  aus.fill(0);
  aus[0] = f / seiten;
  aus[5] = f;
  aus[10] = fern / (nah - fern);
  aus[11] = -1;
  aus[14] = (fern * nah) / (nah - fern);
  // Das Auge sitzt bei (0, mitteY, abstand): Verschiebung in die Matrix gerechnet.
  aus[12] = 0;
  aus[13] = -mitteY * aus[5];
  const tz = -abstand;
  aus[14] += tz * aus[10];
  aus[15] = -tz;
  return aus;
}
