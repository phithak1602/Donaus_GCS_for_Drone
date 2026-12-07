// ==========================================
// อ่าน/เขียนพารามิเตอร์ ArduCopter โดยแปลงหน่วยให้เรียบร้อยที่จุดเดียว
// ==========================================
//
// ทำไมต้องมีไฟล์นี้
// ----------------
// ระบบเดิมเป็นของ Rover ซึ่งใช้ WP_RADIUS / WP_SPEED หน่วยเมตรตรง ๆ โค้ดทั้ง
// ระบบจึงเอาค่าจากบอร์ดมาใช้ได้เลย  พอเปลี่ยนมาเป็น Copter หน่วยกลายเป็น
// เซนติเมตรเกือบทั้งหมด ถ้าปล่อยให้แต่ละไฟล์คูณ/หาร 100 เอง จะมีที่ไหนสัก
// ที่พลาดแน่นอน และความผิดพลาดแบบนั้นจบลงที่โดรนบินผิดความสูงหรือค้างกลางอากาศ
//
// กติกาของทั้งระบบ
//   * ทุกอย่างที่ออกจากไฟล์นี้เป็น **เมตร / เมตรต่อวินาที / องศา** เสมอ
//   * ทุกอย่างที่ส่งเข้าไฟล์นี้เพื่อเขียนลงบอร์ดก็เป็นหน่วยเดียวกัน
//   * ไม่มีที่อื่นในโปรเจกต์ที่คูณ 100 กับพารามิเตอร์อีก

import { COPTER_PARAM_UNITS, DRONE_DEFAULTS } from '../config.js';

/** พารามิเตอร์ที่หน้าเว็บอ่านมาใช้คำนวณเวลาบิน/ตรวจความปลอดภัย */
export const FLIGHT_PARAMS = [
  'WPNAV_SPEED',
  'WPNAV_SPEED_UP',
  'WPNAV_SPEED_DN',
  'WPNAV_ACCEL',
  'WPNAV_RADIUS',
  'RTL_ALT',
  'LAND_SPEED',
  'ANGLE_MAX',
  'FENCE_ALT_MAX',
  'BATT_CAPACITY',
  'WP_YAW_BEHAVIOR',
];

/** ค่าที่ใช้เมื่อยังไม่ได้ต่อบอร์ด — หน่วยเดียวกับที่บอร์ดเก็บ (ส่วนใหญ่เป็น ซม.) */
export const DEFAULT_PARAMS = {
  WPNAV_SPEED: DRONE_DEFAULTS.cruiseSpeed * 100,
  WPNAV_SPEED_UP: DRONE_DEFAULTS.climbSpeed * 100,
  WPNAV_SPEED_DN: DRONE_DEFAULTS.descentSpeed * 100,
  WPNAV_ACCEL: 250,
  WPNAV_RADIUS: DRONE_DEFAULTS.fallbackWpRadius * 100,
  RTL_ALT: 1500,
  LAND_SPEED: DRONE_DEFAULTS.landSpeed * 100,
  ANGLE_MAX: 3000,
  FENCE_ALT_MAX: 100,
  BATT_CAPACITY: 0,
  WP_YAW_BEHAVIOR: 2,
};

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * ค่าพารามิเตอร์ในหน่วยที่มนุษย์ใช้ (เมตร / ม.ต่อวินาที / องศา)
 *
 * @param {object} params  ค่าดิบที่อ่านมาจากบอร์ด
 * @param {string} name    ชื่อพารามิเตอร์
 * @param {number} [fallback] ค่าที่คืนเมื่อบอร์ดไม่มีตัวนี้ (หน่วยมนุษย์แล้ว)
 */
export function readParam(params, name, fallback = null) {
  const raw = params ? params[name] : undefined;
  if (!isNum(raw)) return fallback;
  const scale = COPTER_PARAM_UNITS[name] ?? 1;
  return raw / scale;
}

/** แปลงค่าหน่วยมนุษย์กลับเป็นหน่วยที่บอร์ดต้องการ ก่อนเขียนลงบอร์ด */
export function toBoardUnits(name, humanValue) {
  const scale = COPTER_PARAM_UNITS[name] ?? 1;
  return Number(humanValue) * scale;
}

/**
 * รวมค่าที่การวางแผนภารกิจต้องใช้ ให้อยู่ในหน่วยเดียวกันหมด
 *
 * คืนค่าครบทุกตัวเสมอ ถ้าบอร์ดไม่มีตัวไหนจะใช้ค่าปริยายของ DRONE_DEFAULTS
 * ทำให้หน้าวางแผนทำงานได้เต็มรูปแบบตั้งแต่ก่อนต่อบอร์ด
 */
export function flightProfile(params) {
  const p = params || {};
  return {
    cruiseSpeed: readParam(p, 'WPNAV_SPEED', DRONE_DEFAULTS.cruiseSpeed) || DRONE_DEFAULTS.cruiseSpeed,
    climbSpeed: readParam(p, 'WPNAV_SPEED_UP', DRONE_DEFAULTS.climbSpeed) || DRONE_DEFAULTS.climbSpeed,
    descentSpeed: readParam(p, 'WPNAV_SPEED_DN', DRONE_DEFAULTS.descentSpeed) || DRONE_DEFAULTS.descentSpeed,
    accel: readParam(p, 'WPNAV_ACCEL', 2.5) || 2.5,
    wpRadius: readParam(p, 'WPNAV_RADIUS', DRONE_DEFAULTS.fallbackWpRadius) || DRONE_DEFAULTS.fallbackWpRadius,
    rtlAlt: readParam(p, 'RTL_ALT', 15),
    landSpeed: readParam(p, 'LAND_SPEED', DRONE_DEFAULTS.landSpeed) || DRONE_DEFAULTS.landSpeed,
    angleMax: readParam(p, 'ANGLE_MAX', 30),
    // FENCE_ALT_MAX = 0 แปลว่า "ไม่จำกัด" ตามเอกสาร ArduPilot ไม่ใช่ "ห้ามบินสูงเกิน 0"
    fenceAltMax: (() => {
      const v = readParam(p, 'FENCE_ALT_MAX', null);
      return isNum(v) && v > 0 ? v : null;
    })(),
    battCapacity: readParam(p, 'BATT_CAPACITY', 0),
  };
}
