// ==========================================
// โปรไฟล์ความสูงของภารกิจโดรน
// ==========================================
//
// ในระบบรถ ความสูงเป็นตัวเลขที่เขียนลงไฟล์เพื่อให้เปิดใน Mission Planner ได้
// เท่านั้น ไม่มีผลอะไรกับการวิ่ง  ของโดรนมันคือคำสั่งจริง จุดที่ความสูงเป็น 0
// แปลว่า "บินลงไปที่ระดับจุดปล่อย" ซึ่งคือการชน
//
// ไฟล์นี้จึงทำสามอย่าง
//   1. เก็บความสูงรายจุด (แก้เฉพาะบางจุดได้ ที่เหลือใช้ค่ากลาง)
//   2. สร้างโปรไฟล์แบบต่าง ๆ  ระดับเดียว / ไต่ทีละขั้น / ตามจุดที่กำหนดเอง
//   3. ตรวจความปลอดภัยของโปรไฟล์ก่อนอัปโหลด
//
// ทุกความสูงในไฟล์นี้เป็น "เมตร" และอ้างอิงเฟรมที่ผู้ใช้เลือกไว้ในหน้าวางแผน

import { distanceM } from './geo.js';
import { DRONE_DEFAULTS, MAX_LEGAL_ALT_M } from '../config.js';

/**
 * รูปแบบการไล่ความสูงตลอดเส้นทาง
 *
 *   level     ทุกจุดสูงเท่ากัน — งานสำรวจ/ทำแผนที่ต้องใช้แบบนี้เท่านั้น
 *             เพราะมาตราส่วนของภาพต้องคงที่ ไม่งั้นต่อภาพแล้วเพี้ยน
 *   ramp      ไต่จากความสูงเริ่มต้นไปความสูงปลายทางแบบเชิงเส้นตามระยะทาง
 *             ใช้กับพื้นที่ลาดเอียง เพื่อให้ระยะห่างจากพื้นใกล้เคียงกันตลอด
 *   manual    ใช้ค่าที่ผู้ใช้กำหนดรายจุด
 */
export const ALT_MODES = [
  { id: 'level', label: 'ระดับเดียวตลอด', hint: 'ทุกจุดสูงเท่ากัน — งานสำรวจ/ต่อภาพต้องใช้แบบนี้' },
  { id: 'ramp', label: 'ไต่ระดับตลอดเส้นทาง', hint: 'ไต่จากความสูงต้นทางไปปลายทาง เหมาะกับพื้นที่ลาดเอียง' },
  { id: 'manual', label: 'กำหนดรายจุดเอง', hint: 'ตั้งความสูงเฉพาะจุดที่ต้องการ ที่เหลือใช้ค่ากลาง' },
];

const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * คีย์ของจุด — ใช้ผูกความสูงที่ผู้ใช้กำหนดเองไว้กับ "ตำแหน่ง" ไม่ใช่ "ลำดับ"
 *
 * ทำไมไม่ใช้ลำดับจุด
 * ----------------
 * ลำดับจุดเปลี่ยนได้โดยที่ผู้ใช้ไม่ได้สั่งสร้างเส้นทางใหม่เลย — แค่ปรับ
 * "ระยะขาสั้นสุด" หรือ "ค่าคลาดเคลื่อนสูงสุด" ตัวลดจุดก็ตัดจุดออกไปแล้ว
 * ทุกจุดหลังจากนั้นเลื่อนลำดับขึ้นมาหนึ่งช่อง
 *
 * ถ้าผูกด้วยลำดับ ความสูง 60 ม. ที่ตั้งไว้ให้ "จุดที่ 5" จะย้ายไปอยู่กับจุดอื่น
 * ที่คนละตำแหน่งกันเงียบ ๆ โดยไม่มีอะไรบอก ซึ่งคือคำสั่งให้โดรนบินผิดความสูง
 * ผิดที่  ผูกด้วยพิกัดแล้วเรื่องนี้เกิดไม่ได้ — จุดที่ถูกตัดออกไปก็แค่ไม่มี
 * ความสูงที่กำหนดเองมาใช้ ซึ่งเป็นพฤติกรรมที่ถูกต้อง
 *
 * ปัดเป็น 7 ตำแหน่ง = ราว 1.1 ซม. ซึ่งเท่ากับความละเอียดของ MISSION_ITEM_INT
 * (degE7) ที่ส่งลงสายอยู่แล้ว จึงไม่มีทางที่สองจุดต่างกันจะได้คีย์เดียวกัน
 */
export function pointKey(pt) {
  if (!Array.isArray(pt) || pt.length < 2) return null;
  const lat = Number(pt[0]);
  const lng = Number(pt[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `${lat.toFixed(7)},${lng.toFixed(7)}`;
}

/**
 * สร้างความสูงของทุกจุดบนเส้นทาง
 *
 * @param {Array<[number,number]>} points  พิกัดที่จะส่งขึ้นโดรน (ไม่รวม HOME)
 * @param {object} opts
 * @param {string} opts.mode          'level' | 'ramp' | 'manual'
 * @param {number} opts.cruiseAlt     ความสูงหลัก (เมตร)
 * @param {number} opts.endAlt        ความสูงปลายทาง ใช้เฉพาะโหมด ramp
 * @param {object} opts.overrides     { [pointKey(จุด)]: ความสูง } ใช้ได้ทุกโหมด
 * @returns {number[]} ความสูงเรียงตามลำดับจุด ความยาวเท่ากับ points
 */
export function buildAltitudes(points, opts = {}) {
  const {
    mode = 'level',
    cruiseAlt = DRONE_DEFAULTS.cruiseAlt,
    endAlt = null,
    overrides = {},
  } = opts;

  const n = Array.isArray(points) ? points.length : 0;
  if (n === 0) return [];

  const base = num(cruiseAlt, DRONE_DEFAULTS.cruiseAlt);
  const out = new Array(n).fill(base);

  if (mode === 'ramp' && n > 1) {
    const target = num(endAlt, base);
    // ไล่ตามระยะทางสะสม ไม่ใช่ตามลำดับจุด
    //
    // ต่างกันมากกับเส้นทางกวาดพื้นที่ ซึ่งจุดกระจุกอยู่ตรงหัวแถวเป็นสิบจุด
    // แต่กลางแถวยาวเป็นร้อยเมตรมีแค่สองจุด  ถ้าไล่ตามลำดับจุด โดรนจะไต่
    // เกือบทั้งหมดตรงหัวแถวแล้วบินระนาบยาว ๆ ซึ่งไม่ใช่สิ่งที่ผู้ใช้สั่ง
    const cum = [0];
    for (let i = 1; i < n; i += 1) {
      cum[i] = cum[i - 1] + distanceM(points[i - 1], points[i]);
    }
    const total = cum[n - 1];
    for (let i = 0; i < n; i += 1) {
      const t = total > 0 ? cum[i] / total : i / Math.max(1, n - 1);
      out[i] = base + (target - base) * t;
    }
  }

  // ค่าที่ผู้ใช้กำหนดเองทับได้เสมอ ไม่ว่าจะอยู่โหมดไหน
  //
  // ไล่จาก "จุด" ไปหา override ไม่ใช่ไล่จาก override ไปหาจุด  ทำให้ override
  // ที่ชี้ไปยังจุดซึ่งถูกตัดออกไปแล้ว ตกหายไปเองโดยไม่ไปทับจุดอื่น
  const ov = overrides || {};
  if (Object.keys(ov).length > 0) {
    for (let i = 0; i < n; i += 1) {
      const key = pointKey(points[i]);
      if (key === null) continue;
      if (!Object.prototype.hasOwnProperty.call(ov, key)) continue;
      const alt = Number(ov[key]);
      if (Number.isFinite(alt)) out[i] = alt;
    }
  }

  return out.map((a) => Math.round(a * 10) / 10);
}

/**
 * ตรวจความปลอดภัยของโปรไฟล์ความสูง
 *
 * คืนรายการปัญหาแยกเป็นสองระดับ
 *   errors    ห้ามอัปโหลดโดยไม่ยืนยัน — เป็นคำสั่งที่ทำให้โดรนตก
 *   warnings  ควรรู้ไว้ แต่ตัดสินใจเองได้
 */
export function checkAltitudes(altitudes, opts = {}) {
  const {
    minAlt = DRONE_DEFAULTS.minAlt,
    takeoffAlt = DRONE_DEFAULTS.takeoffAlt,
    fenceAltMax = null,
    legalMax = MAX_LEGAL_ALT_M,
    frameId = 'relative',
  } = opts;

  const errors = [];
  const warnings = [];
  const alts = Array.isArray(altitudes) ? altitudes : [];
  if (alts.length === 0) return { errors, warnings, ok: true };

  const lo = Math.min(...alts);
  const hi = Math.max(...alts);

  // ความสูงแบบ AMSL เทียบกับ 0 ไม่ได้ เพราะ 0 คือระดับน้ำทะเล ไม่ใช่พื้นดิน
  if (frameId !== 'absolute') {
    const belowGround = alts.filter((a) => a <= 0).length;
    if (belowGround > 0) {
      errors.push(`มี ${belowGround} จุดที่ความสูง ≤ 0 ม. — เท่ากับสั่งให้บินลงพื้น`);
    }
    const tooLow = alts.filter((a) => a > 0 && a < minAlt).length;
    if (tooLow > 0) {
      warnings.push(`มี ${tooLow} จุดที่ต่ำกว่า ${minAlt} ม. ระวังต้นไม้ สายไฟ และเสาสัญญาณ`);
    }
    if (num(takeoffAlt) > 0 && lo > 0 && num(takeoffAlt) > hi) {
      warnings.push(
        `ความสูงตอนบินขึ้น ${takeoffAlt} ม. สูงกว่าทุกจุดในเส้นทาง (สูงสุด ${hi.toFixed(1)} ม.) `
        + 'โดรนจะไต่ขึ้นแล้วร่วงลงทันที'
      );
    }
  }

  if (fenceAltMax && hi > fenceAltMax) {
    errors.push(
      `จุดสูงสุด ${hi.toFixed(1)} ม. เกินรั้วความสูงในบอร์ด (FENCE_ALT_MAX = ${fenceAltMax} ม.) `
      + 'โดรนจะถูกบังคับให้ทำ RTL กลางภารกิจ'
    );
  }
  if (legalMax && hi > legalMax) {
    warnings.push(`จุดสูงสุด ${hi.toFixed(1)} ม. เกินเพดาน ${legalMax} ม. ตามกฎการบินโดรน`);
  }

  return { errors, warnings, ok: errors.length === 0 };
}

/**
 * สรุปโปรไฟล์ความสูงเป็นตัวเลขที่เอาไปแสดงได้
 *
 * climbM / descentM คือระยะไต่และร่วงสะสม ซึ่งเป็นตัวกินเวลาบินและแบตเตอรี่
 * มากกว่าระยะทางแนวราบเสียอีก — ไต่ 1 เมตรกินพลังงานพอ ๆ กับบินราบหลายเมตร
 */
export function altitudeSummary(altitudes, takeoffAlt = 0) {
  const alts = Array.isArray(altitudes) ? altitudes : [];
  if (alts.length === 0) {
    return { min: 0, max: 0, climbM: 0, descentM: 0, flat: true };
  }

  let climbM = 0;
  let descentM = 0;

  // ขาแรก: จากความสูงตอนบินขึ้นไปยังจุดแรก
  const first = alts[0] - num(takeoffAlt, 0);
  if (first > 0) climbM += first;
  else descentM += -first;

  for (let i = 1; i < alts.length; i += 1) {
    const d = alts[i] - alts[i - 1];
    if (d > 0) climbM += d;
    else descentM += -d;
  }

  const min = Math.min(...alts);
  const max = Math.max(...alts);
  return {
    min,
    max,
    climbM,
    descentM,
    flat: max - min < 0.05,
  };
}
