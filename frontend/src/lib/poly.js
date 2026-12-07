// ==========================================
// เรขาคณิตของรูปหลายเหลี่ยมบนระนาบ (หน่วยเมตร)
// ==========================================
//
// สองฟังก์ชันนี้เดิมอยู่ใน lib/trailer.js ซึ่งเป็นโมดูลของ "ระบบรถพ่วง"
// ทั้งที่มันไม่เกี่ยวอะไรกับรถพ่วงเลย เป็นเรขาคณิตล้วน ๆ ที่ตัวตรวจเส้นทาง
// (despike.js, rowPath.js) เรียกใช้  พอถอดระบบรถพ่วงออกตอนเปลี่ยนมาเป็นโดรน
// จึงย้ายมาไว้ที่นี่ เนื้อฟังก์ชันเหมือนเดิมทุกบรรทัด

const cross = (ox, oy, ax, ay, bx, by) => (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);

/** จุด p อยู่ในรูปหลายเหลี่ยมไหม (ray casting) */
export function pointInPoly(p, poly) {
  const [px, py] = p;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** ส่วนของเส้นตรง p1p2 ตัดกับ p3p4 ไหม */
export function segIntersect(p1, p2, p3, p4) {
  const d1 = cross(p3[0], p3[1], p4[0], p4[1], p1[0], p1[1]);
  const d2 = cross(p3[0], p3[1], p4[0], p4[1], p2[0], p2[1]);
  const d3 = cross(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
  const d4 = cross(p1[0], p1[1], p2[0], p2[1], p4[0], p4[1]);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  // กรณีเรียงกันบนเส้นเดียว (แตะกันพอดี) — นับว่าชน เพราะเป็นการสัมผัสจริง
  const on = (a, b, p) =>
    Math.abs(cross(a[0], a[1], b[0], b[1], p[0], p[1])) < 1e-12 &&
    p[0] >= Math.min(a[0], b[0]) - 1e-12 && p[0] <= Math.max(a[0], b[0]) + 1e-12 &&
    p[1] >= Math.min(a[1], b[1]) - 1e-12 && p[1] <= Math.max(a[1], b[1]) + 1e-12;
  return on(p3, p4, p1) || on(p3, p4, p2) || on(p1, p2, p3) || on(p1, p2, p4);
}
