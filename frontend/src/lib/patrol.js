// ==========================================
// ภารกิจลาดตระเวน — บินเส้นทางเดิมซ้ำตามตารางเวลา
// ==========================================
//
// ต่างจากอีกสองแบบยังไง
// -------------------
//   วางแผนการบิน  บินครั้งเดียวให้ทั่วพื้นที่ (งานสำรวจ)
//   ส่งของ        บินไปหลายปลายทาง แต่ละจุดทำอะไรบางอย่างตรงนั้น
//   ลาดตระเวน     บิน "เส้นทางเดิม" ซ้ำ ๆ ตามเวลาที่ตั้งไว้
//
// สิ่งที่ลาดตระเวนต้องการซึ่งอีกสองแบบไม่ต้องการเลยคือ **เวลา**
// เส้นทางเป็นแค่เส้นเดียวที่วาดครั้งเดียวแล้วใช้ยาว ๆ  ของที่เปลี่ยนคือ
// "รอบต่อไปออกกี่โมง" ซึ่งเป็นข้อมูลที่ไม่เคยมีในระบบนี้มาก่อน
//
// เรื่องที่ต้องเข้าใจก่อนอ่านโค้ดส่วนเวลา
// ----------------------------------
// ช่วงเวลาทำงานข้ามเที่ยงคืนได้ (เช่น 22:00-06:00) ซึ่งเป็นกรณีปกติของงาน
// ลาดตระเวนกลางคืน  การคิดแบบ "เริ่ม <= t <= จบ" ตรง ๆ จะใช้ไม่ได้ทันที
// ทุกฟังก์ชันในไฟล์นี้จึงทำงานบน "นาทีนับจากเที่ยงคืน" แล้วเทียบสองช่วงแยกกัน
import { DRONE_DEFAULTS, MAV_CMD, MAV_FRAME_GLOBAL, MAV_FRAME_GLOBAL_RELATIVE_ALT } from '../config.js';
import { appendMissionEnding, makeItem } from './missionFormat.js';
import { pathLengthM } from './geo.js';

export const PATROL_DEFAULTS = {
  // ---- ตารางเวลา ----
  startTime: '06:00',
  endTime: '18:00',
  intervalMin: 60,     // ออกลาดตระเวนทุกกี่นาที
  // ---- การบิน ----
  cruiseAlt: 40,       // ลาดตระเวนบินสูงกว่างานสำรวจ เพราะเน้นมองกว้าง ไม่เน้นรายละเอียด
  takeoffAlt: 10,
  loiterSec: 0,        // ลอยดูที่จุดตรวจกี่วินาที (0 = บินผ่าน)
  missionSpeed: '',
};

/** จำนวนนาทีใน 1 วัน */
const DAY_MIN = 24 * 60;

/**
 * แปลง "HH:MM" เป็นนาทีนับจากเที่ยงคืน — คืน null ถ้าใช้ไม่ได้
 *
 * ต้องกันค่าพังให้หมดตรงนี้ที่เดียว เพราะค่ามาจากช่องกรอกของผู้ใช้
 * ถ้าปล่อย NaN หลุดไป ตารางเวลาทั้งหน้าจะกลายเป็น "Invalid Date" เงียบ ๆ
 */
export function parseHm(text) {
  if (typeof text !== 'string') return null;
  const m = text.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/** แปลงนาทีนับจากเที่ยงคืนกลับเป็น "HH:MM" */
export function formatHm(minutes) {
  const t = ((Math.round(minutes) % DAY_MIN) + DAY_MIN) % DAY_MIN;
  const h = Math.floor(t / 60);
  const m = t % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * ความยาวของช่วงเวลาทำงาน (นาที)
 *
 * ข้ามเที่ยงคืนได้ — 22:00-06:00 คือ 8 ชั่วโมง ไม่ใช่ -16 ชั่วโมง
 * ถ้าเริ่มกับจบเป็นเวลาเดียวกัน ถือว่า "ทั้งวัน" (24 ชม.) ไม่ใช่ 0 นาที
 * เพราะคนที่ตั้ง 00:00-00:00 ตั้งใจจะให้บินตลอดเวลา
 */
export function windowMinutes(startMin, endMin) {
  if (startMin == null || endMin == null) return 0;
  if (startMin === endMin) return DAY_MIN;
  return endMin > startMin ? endMin - startMin : DAY_MIN - startMin + endMin;
}

/** เวลานี้อยู่ในช่วงทำงานไหม (นาทีนับจากเที่ยงคืนทั้งหมด) */
export function inWindow(nowMin, startMin, endMin) {
  if (startMin == null || endMin == null) return false;
  if (startMin === endMin) return true;                    // ทั้งวัน
  if (endMin > startMin) return nowMin >= startMin && nowMin < endMin;
  return nowMin >= startMin || nowMin < endMin;            // ข้ามเที่ยงคืน
}

/**
 * รายชื่อเวลาที่จะออกลาดตระเวนในหนึ่งวัน
 *
 * นับจากเวลาเริ่มไปทีละช่วง จนกว่าจะพ้นช่วงทำงาน  รอบสุดท้ายต้องออก
 * "ก่อน" เวลาจบ ไม่ใช่ตรงเวลาจบพอดี เพราะออกตอนนั้นก็บินไม่ทันอยู่ดี
 *
 * @returns {number[]} นาทีนับจากเที่ยงคืน
 */
export function patrolRunTimes(startMin, endMin, intervalMin) {
  const step = Math.round(Number(intervalMin));
  if (startMin == null || endMin == null) return [];
  if (!Number.isFinite(step) || step <= 0) return [];

  const span = windowMinutes(startMin, endMin);
  const out = [];
  // กันลูปยาวเกินเหตุถ้าใส่ช่วงเล็กมาก (เช่น 1 นาที = 1,440 รอบ)
  const MAX = 500;
  for (let t = 0; t < span && out.length < MAX; t += step) {
    out.push((startMin + t) % DAY_MIN);
  }
  return out;
}

/**
 * รอบต่อไปออกกี่โมง
 *
 * ต้องคืน Date จริง ไม่ใช่แค่ "HH:MM" เพราะหน้าจอต้องนับถอยหลังได้
 * และรอบต่อไปอาจเป็นของ "พรุ่งนี้" เมื่อวันนี้หมดรอบแล้ว
 *
 * @param {Date} now
 * @returns {{at: Date, minutesAway: number, index: number}|null}
 */
export function nextPatrolAt(now, startMin, endMin, intervalMin) {
  const times = patrolRunTimes(startMin, endMin, intervalMin);
  if (times.length === 0) return null;

  const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;

  /*
    ต้องเรียงเวลาตาม "ลำดับที่จะเกิดขึ้นจริง" ไม่ใช่ตามตัวเลข

    ช่วง 22:00-06:00 ให้ค่า [1320, 1380, 0, 60, ...] ซึ่งเรียงตัวเลขแล้วผิด
    ลำดับจริง  จึงต้องวัดจาก "อีกกี่นาทีถึงเวลานั้น" แทนการเทียบตัวเลขตรง ๆ
  */
  let best = null;
  times.forEach((t, index) => {
    let away = t - nowMin;
    if (away < 0) away += DAY_MIN;          // ผ่านไปแล้ววันนี้ -> รอบพรุ่งนี้
    if (best === null || away < best.minutesAway) best = { minutesAway: away, index };
  });
  if (!best) return null;

  const at = new Date(now.getTime() + best.minutesAway * 60000);
  at.setSeconds(0, 0);
  return { at, minutesAway: best.minutesAway, index: best.index };
}

/**
 * สรุปตารางเวลาเป็นตัวเลขที่เอาไปตัดสินใจได้
 *
 * @param {object} sched {startTime, endTime, intervalMin}
 * @param {number} flightSeconds เวลาบินต่อรอบ (จากตัวประมาณเวลา)
 */
export function patrolSchedule(sched = {}, flightSeconds = 0) {
  const startMin = parseHm(sched.startTime);
  const endMin = parseHm(sched.endTime);
  const interval = Math.round(Number(sched.intervalMin));
  const times = patrolRunTimes(startMin, endMin, interval);
  const span = windowMinutes(startMin, endMin);

  return {
    valid: startMin != null && endMin != null && Number.isFinite(interval) && interval > 0,
    startMin,
    endMin,
    interval,
    times,
    runsPerDay: times.length,
    windowMin: span,
    // เวลาบินรวมต่อวัน เทียบกับความยาวช่วงทำงาน — เกิน 100% = ตารางแน่นเกินจริง
    dutyPercent: span > 0 && flightSeconds > 0
      ? Math.round(((times.length * flightSeconds) / 60 / span) * 100)
      : 0,
    // เวลาที่เหลือให้เปลี่ยนแบตระหว่างรอบ
    gapMin: Number.isFinite(interval) ? interval - flightSeconds / 60 : 0,
  };
}

/**
 * ตรวจตารางเวลาก่อนใช้งานจริง
 *
 * เน้นเรื่องที่ "ตั้งแล้วดูเหมือนได้ แต่ทำจริงไม่ได้" ซึ่งเป็นสิ่งที่คนตั้ง
 * ตารางมองไม่เห็น เพราะตอนตั้งมันเป็นแค่ตัวเลขสองตัว
 */
export function checkPatrolSchedule(sched, flightSeconds = 0, batteryMin = DRONE_DEFAULTS.flightTimeMin) {
  const errors = [];
  const warnings = [];
  const s = patrolSchedule(sched, flightSeconds);

  if (parseHm(sched.startTime) == null) errors.push('เวลาเริ่มไม่ถูกต้อง — ใช้รูปแบบ HH:MM เช่น 06:00');
  if (parseHm(sched.endTime) == null) errors.push('เวลาสิ้นสุดไม่ถูกต้อง — ใช้รูปแบบ HH:MM เช่น 18:00');
  if (!Number.isFinite(s.interval) || s.interval <= 0) {
    errors.push('ระยะห่างระหว่างรอบต้องมากกว่า 0 นาที');
  }
  if (errors.length > 0) return { errors, warnings, ok: false, schedule: s };

  if (s.runsPerDay === 0) {
    errors.push('ช่วงเวลาที่ตั้งไว้สั้นกว่าระยะห่างระหว่างรอบ — จะไม่ได้ออกลาดตระเวนเลยสักรอบ');
  }

  /*
    รอบถี่กว่าเวลาบินหนึ่งรอบ

    ตั้ง "ทุก 10 นาที" แต่บินรอบละ 14 นาที แปลว่ารอบถัดไปถึงกำหนดตั้งแต่
    โดรนยังไม่กลับ  ตารางแบบนี้ไล่ตามตัวเองไม่ทันตั้งแต่รอบที่สอง
  */
  if (flightSeconds > 0 && s.interval > 0) {
    const flightMin = flightSeconds / 60;
    if (flightMin >= s.interval) {
      errors.push(`บินรอบละ ${flightMin.toFixed(0)} นาที แต่ตั้งให้ออกทุก ${s.interval} นาที — `
        + 'รอบถัดไปถึงกำหนดตั้งแต่โดรนยังไม่กลับ');
    } else if (s.gapMin < 15) {
      warnings.push(`เหลือเวลาระหว่างรอบแค่ ${s.gapMin.toFixed(0)} นาที — `
        + 'อาจไม่พอเปลี่ยนแบตและตรวจเครื่องก่อนออกรอบถัดไป');
    }
  }

  // แบตหนึ่งก้อนบินได้รอบเดียว ต้องมีคนเปลี่ยนแบตทุกรอบ
  if (flightSeconds > 0 && s.runsPerDay > 1) {
    const perDay = (s.runsPerDay * flightSeconds) / 60;
    warnings.push(`วันหนึ่งบิน ${s.runsPerDay} รอบ รวม ${perDay.toFixed(0)} นาที — `
      + `ต้องเปลี่ยนแบตราว ${s.runsPerDay} ก้อน (แบตละ ${batteryMin} นาที)`);
  }

  if (s.runsPerDay > 24) {
    warnings.push(`${s.runsPerDay} รอบต่อวันถี่มาก — ต้องมีคนอยู่ประจำตลอดช่วงเวลาทำงาน`);
  }

  return { errors, warnings, ok: errors.length === 0, schedule: s };
}

/**
 * สร้างรายการภารกิจลาดตระเวน
 *
 * โครงเหมือนภารกิจของหน้าวางแผนการบินทุกอย่าง (บินขึ้น -> ไล่จุด -> กลับฐาน)
 * ต่างตรงที่ใส่ "ลอยดู" ที่แต่ละจุดตรวจได้ ซึ่งเป็นสิ่งที่งานลาดตระเวนต้องการ
 * แต่งานสำรวจไม่ต้องการ (งานสำรวจอยากบินผ่านเร็ว ๆ ให้กล้องเก็บภาพต่อเนื่อง)
 *
 * ตัวปิดท้ายใช้ appendMissionEnding() ตัวเดียวกับอีกสองหน้า เพื่อให้เส้นทาง
 * กลับฐานกับการลงจอดที่สถานีทำงานเหมือนกันเป๊ะทั้งระบบ
 *
 * @param {Array<[number,number]>} points จุดตรวจตามลำดับ
 * @param {object} opts
 */
export function buildPatrolItems(points, opts = {}) {
  const {
    home = null,
    homeAlt = 0,
    frame = MAV_FRAME_GLOBAL_RELATIVE_ALT,
    autoTakeoff = true,
    takeoffAlt = PATROL_DEFAULTS.takeoffAlt,
    cruiseAlt = PATROL_DEFAULTS.cruiseAlt,
    loiterSec = 0,
    missionSpeed = null,
    endAction = 'rtl',
    returnPath = [],
    returnAlt = null,
    station = null,
    stationHoverAlt = null,
    stationHoverSec = 0,
  } = opts;

  const pts = Array.isArray(points) ? points : [];
  const items = [];
  const push = (over) => items.push(makeItem({ seq: items.length, ...over }));

  // HOME อยู่เฟรม GLOBAL เสมอ เหมือนที่ Mission Planner เขียน
  push({
    frame: MAV_FRAME_GLOBAL,
    command: MAV_CMD.NAV_WAYPOINT,
    current: 1,
    lat: home ? home[0] : 0,
    lng: home ? home[1] : 0,
    alt: homeAlt,
  });

  // ไม่มีจุดตรวจ = ไม่มีภารกิจ  ห้ามคืน TAKEOFF + RTL เปล่า ๆ เพราะนั่นคือ
  // คำสั่งให้ใบพัดหมุนขึ้นแล้วลงทันทีโดยไม่ได้ไปไหน
  if (pts.length === 0) return items;

  const alt = Math.max(1, Number(cruiseAlt) || PATROL_DEFAULTS.cruiseAlt);

  if (autoTakeoff) {
    push({
      frame,
      command: MAV_CMD.NAV_TAKEOFF,
      lat: 0,
      lng: 0,
      alt: Number(takeoffAlt) || PATROL_DEFAULTS.takeoffAlt,
    });
  }

  if (missionSpeed != null && Number(missionSpeed) > 0) {
    push({
      frame,
      command: MAV_CMD.DO_CHANGE_SPEED,
      p1: 1,
      p2: Number(missionSpeed),
      p3: -1,
      lat: 0,
      lng: 0,
      alt: 0,
    });
  }

  const hold = Math.max(0, Number(loiterSec) || 0);
  pts.forEach((p) => {
    if (hold > 0) {
      // ลอยนิ่งอยู่ตรงจุดตรวจให้คนดูภาพจากกล้องได้ทัน
      push({ frame, command: MAV_CMD.NAV_LOITER_TIME, p1: hold, lat: p[0], lng: p[1], alt });
    } else {
      push({ frame, command: MAV_CMD.NAV_WAYPOINT, lat: p[0], lng: p[1], alt });
    }
  });

  appendMissionEnding(items, {
    frame,
    endAction,
    returnPath,
    returnAlt,
    station,
    stationHoverAlt,
    stationHoverSec,
    lastPoint: pts[pts.length - 1] || null,
    lastAlt: alt,
  });

  return items;
}

/**
 * ลำดับจุดสำหรับการจำลองการบิน
 *
 * ลาดตระเวนบินที่ความสูงเดียวตลอด จุดต่างกันแค่ "ลอยดูกี่วินาที"
 * ซึ่งเป็นสิ่งที่ต้องเห็นในการจำลอง เพราะถ้าตั้งลอยดูจุดละ 20 วินาที
 * กับ 12 จุด นั่นคือ 4 นาทีที่โดรนไม่ได้ขยับเลย — เป็นสัดส่วนใหญ่ของรอบ
 *
 * @param {Array<[number,number]>} points
 * @param {object} opts {cruiseAlt, loiterSec}
 */
export function patrolSimNodes(points, opts = {}) {
  const pts = Array.isArray(points) ? points : [];
  const alt = Math.max(1, Number(opts.cruiseAlt) || PATROL_DEFAULTS.cruiseAlt);
  const hold = Math.max(0, Number(opts.loiterSec) || 0);
  return pts.map((p) => ({
    lat: p[0], lng: p[1], alt, phase: 'patrol', holdSec: hold,
  }));
}

/** ระยะทางของเส้นทางลาดตระเวนหนึ่งรอบ (ไม่รวมขากลับ) */
export function patrolDistance(points) {
  return pathLengthM(Array.isArray(points) ? points : []);
}

export default buildPatrolItems;
