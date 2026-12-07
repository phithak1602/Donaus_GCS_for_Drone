// ==========================================
// ประมาณเวลาบินของภารกิจโดรน จากค่าพารามิเตอร์จริงในบอร์ด
// ==========================================
//
// เวอร์ชันก่อนหน้าเป็นของรถตัดหญ้า เวลาส่วนใหญ่หมดไปกับการ "หยุดหมุนอยู่กับที่"
// ที่ปลายแถว (pivot turn) ซึ่งเป็นพฤติกรรมของรถที่บังคับด้วยล้อสองข้าง
// โดรนหลายใบพัดไม่มีข้อจำกัดนั้นเลย — หันหัวไปทางไหนก็บินไปทางนั้นได้ทันที
//
// สิ่งที่กินเวลาของโดรนคนละเรื่องกันโดยสิ้นเชิง
// -------------------------------------------
//   1. บินขึ้น          ไต่จากพื้นถึงความสูงภารกิจด้วย WPNAV_SPEED_UP
//   2. บินแนวราบ        ด้วย WPNAV_SPEED
//   3. ไต่/ร่วงระหว่างทาง เมื่อความสูงแต่ละจุดไม่เท่ากัน
//   4. ชะลอตัวเข้าโค้ง   ยิ่งหักมุมชัน ยิ่งต้องลดความเร็วลง
//   5. บินกลับฐาน + ลงจอด  ช่วงสุดท้ายลงด้วย LAND_SPEED ซึ่งช้ามาก (0.5 ม./วิ)
//
// ข้อ 5 คือส่วนที่คนประเมินต่ำที่สุด: ลงจอดจาก 30 เมตรด้วย LAND_SPEED 0.5 ม./วิ
// ใช้เวลาเป็นนาที ทั้งที่ระยะทางแนวราบเป็นศูนย์
//
// อ้างอิงพารามิเตอร์ ArduCopter (หน่วยดิบเป็นเซนติเมตร แปลงที่ copterParams.js)
//   WPNAV_SPEED     ความเร็วแนวราบในโหมด AUTO
//   WPNAV_SPEED_UP  ความเร็วไต่ขึ้น
//   WPNAV_SPEED_DN  ความเร็วร่วงลง
//   WPNAV_ACCEL     อัตราเร่ง/หน่วงแนวราบ
//   WPNAV_RADIUS    รัศมีถึงจุด — จุดที่ห่างกันน้อยกว่านี้จะถูกรวบเป็นโค้งเดียว
//   LAND_SPEED      ความเร็วช่วงลงจอดสุดท้าย
//   RTL_ALT         ความสูงตอนบินกลับฐาน
//
// ผลลัพธ์เป็น "ค่าประมาณขั้นต่ำ" — ของจริงช้ากว่านี้เสมอ เพราะยังไม่ได้คิดลม
// การรอ GPS นิ่งก่อนออกตัว และการหันหัวกล้องระหว่างทาง

import { distanceM, bearingDeg, angleDiff } from './geo.js';
import { flightProfile } from './copterParams.js';
import { DEFAULT_PARAMS } from './copterParams.js';
import { DRONE_DEFAULTS } from '../config.js';

export { DEFAULT_PARAMS };

/** ชื่อพารามิเตอร์ที่ต้องอ่านจากบอร์ด */
export const TIME_PARAMS = Object.keys(DEFAULT_PARAMS);

const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** ความเร็วแนวราบที่ใช้คำนวณ (ม./วิ) */
export function cruiseSpeed(params = {}) {
  return flightProfile(params).cruiseSpeed;
}

/**
 * เวลาที่ใช้บินหนึ่งขาแนวราบ โดยรู้ว่าเริ่มจากหยุดนิ่งไหม และจบด้วยการหยุดไหม
 *
 * ถ้าขาสั้นเกินกว่าจะเร่งถึงความเร็วเดินทางได้ จะได้โปรไฟล์สามเหลี่ยม
 * (เร่งขึ้นแล้วหน่วงลงทันที ไม่มีช่วงความเร็วคงที่)
 */
function legTime(d, v, accel, startsStopped, endsStopped) {
  if (d <= 0) return 0;
  const a = accel > 0 ? accel : 2.5;

  const dAcc = startsStopped ? (v * v) / (2 * a) : 0;
  const dDec = endsStopped ? (v * v) / (2 * a) : 0;

  if (dAcc + dDec <= d) {
    const tAcc = startsStopped ? v / a : 0;
    const tDec = endsStopped ? v / a : 0;
    return tAcc + tDec + (d - dAcc - dDec) / v;
  }

  if (startsStopped && endsStopped) {
    const vPeak = Math.sqrt(a * d);
    return (2 * vPeak) / a;
  }
  return Math.sqrt((2 * d) / a);
}

/**
 * ความเร็วที่โดรนผ่านหัวมุมได้ โดยไม่หลุดออกนอกรัศมีถึงจุด
 *
 * ArduCopter เข้าโค้งด้วยเส้นโค้ง S-Curve ที่กว้างประมาณ WPNAV_RADIUS
 * ความเร็วสูงสุดที่โค้งรัศมี r รับได้ คือ  v = sqrt(a · r)
 * มุมยิ่งหักใกล้ 180° เส้นโค้งยิ่งแคบลง จึงคูณด้วยตัวประกอบตามมุมที่หัก
 *
 * มุมหัก 180° (บินกลับทางเดิม) ได้ 0 — โดรนต้องหยุดสนิทแล้วออกตัวใหม่
 * ซึ่งเป็นสิ่งที่เกิดจริงตรงหัวแถวของเส้นทางกวาดพื้นที่
 */
function cornerSpeed(turnDeg, radius, accel, cruise) {
  const t = Math.min(180, Math.abs(turnDeg));
  if (t < 5) return cruise;                      // แทบไม่เลี้ยว — ไม่ต้องชะลอ
  if (t >= 175) return 0;                        // กลับทางเดิม — ต้องหยุดสนิท
  const r = radius > 0 ? radius : DRONE_DEFAULTS.fallbackWpRadius;
  const a = accel > 0 ? accel : 2.5;
  // ครึ่งมุมที่เหลือหลังหัก คือสัดส่วนของรัศมีโค้งที่ใช้ได้จริง
  const shrink = Math.cos((t / 2) * (Math.PI / 180));
  const v = Math.sqrt(a * r) * Math.max(0, shrink);
  return Math.min(cruise, v);
}

/**
 * ประมาณเวลาบินทั้งภารกิจ
 *
 * @param {Array<[number,number]>} points  พิกัด [lat, lng] ตามลำดับที่โดรนจะบิน
 * @param {object} params                  ค่าดิบที่อ่านมาจากบอร์ด
 * @param {object} opts
 * @param {number[]|number} opts.altitudes ความสูงรายจุด (เมตร)
 * @param {number} opts.takeoffAlt         ความสูงตอนบินขึ้น (เมตร)
 * @param {string} opts.endAction          'rtl' | 'land' | 'hold' | 'path'
 * @param {Array<[number,number]>} opts.returnPath เส้นทางกลับฐานที่วาดเอง
 * @param {number} opts.returnAlt           ความสูงขากลับ (เมตร)
 * @param {[number,number]|null} opts.station จุดลงจอดจริง
 * @param {number} opts.stationHoverAlt     ความสูงที่ลอยรอเหนือสถานี (เมตร)
 * @param {number} opts.stationHoverSec     ลอยรอเหนือสถานีกี่วินาที
 */
export function estimateMissionTime(points, params = {}, opts = {}) {
  const prof = flightProfile(params);
  const {
    altitudes = DRONE_DEFAULTS.cruiseAlt,
    takeoffAlt = DRONE_DEFAULTS.takeoffAlt,
    endAction = 'rtl',
    returnPath = [],
    returnAlt = null,
    station = null,
    stationHoverAlt = null,
    stationHoverSec = 0,
  } = opts;

  const v = prof.cruiseSpeed;
  const accel = prof.accel;

  const empty = {
    seconds: 0,
    takeoffSeconds: 0,
    cruiseSeconds: 0,
    climbSeconds: 0,
    returnSeconds: 0,
    landSeconds: 0,
    slowCorners: 0,
    distance: 0,
    climbM: 0,
    descentM: 0,
    speed: v,
    speedKmh: Math.round(v * 3.6 * 10) / 10,
    usable: false,
  };
  if (!Array.isArray(points) || points.length < 2) return empty;

  const n = points.length;
  const altAt = (i) => {
    const a = Array.isArray(altitudes) ? altitudes[i] : altitudes;
    return num(Number(a), DRONE_DEFAULTS.cruiseAlt);
  };

  // ---- 1. บินขึ้น ----
  const toAlt = num(Number(takeoffAlt), DRONE_DEFAULTS.takeoffAlt);
  const takeoffSeconds = toAlt > 0 ? toAlt / prof.climbSpeed : 0;

  // ---- 2. ความเร็วที่ผ่านได้ในแต่ละจุด (จุดปลายทั้งสองข้าง = หยุด) ----
  const passSpeed = new Array(n).fill(v);
  passSpeed[0] = 0;
  passSpeed[n - 1] = 0;
  let slowCorners = 0;
  for (let i = 1; i < n - 1; i += 1) {
    const turn = Math.abs(angleDiff(
      bearingDeg(points[i - 1], points[i]),
      bearingDeg(points[i], points[i + 1])
    ));
    passSpeed[i] = cornerSpeed(turn, prof.wpRadius, accel, v);
    if (passSpeed[i] < v * 0.5) slowCorners += 1;
  }

  // ---- 3. บินแนวราบ + ไต่/ร่วงระหว่างทาง ----
  let distance = 0;
  let cruiseSeconds = 0;
  let climbM = 0;
  let descentM = 0;
  let climbSeconds = 0;

  // ไต่จากความสูงตอนบินขึ้นไปยังความสูงของจุดแรก
  const firstDelta = altAt(0) - toAlt;
  if (firstDelta > 0) {
    climbM += firstDelta;
    climbSeconds += firstDelta / prof.climbSpeed;
  } else if (firstDelta < 0) {
    descentM += -firstDelta;
    climbSeconds += -firstDelta / prof.descentSpeed;
  }

  for (let i = 0; i < n - 1; i += 1) {
    const d = distanceM(points[i], points[i + 1]);
    if (Number.isFinite(d) && d > 0) {
      distance += d;
      cruiseSeconds += legTime(
        d, v, accel,
        passSpeed[i] < v * 0.15,       // ออกตัวจากเกือบหยุด
        passSpeed[i + 1] < v * 0.15    // ต้องหยุดที่ปลายขา
      );
    }

    // การไต่/ร่วงเกิดพร้อมกับการบินหน้า โดรนไม่ได้หยุดไต่แล้วค่อยบิน
    // แต่ถ้าไต่ช้ากว่าที่บินถึง มันจะรอไต่ให้ครบก่อน — ส่วนที่ "รอ" นั้น
    // คือเวลาที่ต้องบวกเพิ่ม ไม่ใช่เวลาไต่ทั้งก้อน
    const dz = altAt(i + 1) - altAt(i);
    if (dz > 0) {
      climbM += dz;
      const need = dz / prof.climbSpeed;
      const have = d > 0 ? d / v : 0;
      climbSeconds += Math.max(0, need - have);
    } else if (dz < 0) {
      descentM += -dz;
      const need = -dz / prof.descentSpeed;
      const have = d > 0 ? d / v : 0;
      climbSeconds += Math.max(0, need - have);
    }
  }

  // ---- 4. จบภารกิจ ----
  let returnSeconds = 0;
  let landSeconds = 0;
  const lastAlt = altAt(n - 1);

  if (endAction === 'rtl') {
    const rtlAlt = num(prof.rtlAlt, 15);
    // ไต่ขึ้นถึง RTL_ALT ก่อน (ถ้ายังไม่ถึง) แล้วบินตรงกลับ HOME
    if (rtlAlt > lastAlt) returnSeconds += (rtlAlt - lastAlt) / prof.climbSpeed;
    const homeDist = distanceM(points[n - 1], points[0]);
    if (Number.isFinite(homeDist)) returnSeconds += homeDist / v;
    landSeconds = landingTime(Math.max(rtlAlt, lastAlt), prof);
  } else if (endAction === 'land') {
    landSeconds = landingTime(lastAlt, prof);
  } else if (endAction === 'path') {
    /*
      ขากลับที่ผู้ใช้ลากเอง

      ต้องนับจริงตามเส้นที่ลาก ไม่ใช่ประมาณด้วยระยะตรงกลับ HOME เหมือน RTL
      เพราะเหตุผลที่ลากเองคือ "ต้องอ้อม" ซึ่งแปลว่าไกลกว่าเส้นตรงอยู่แล้ว
      ถ้าคิดเป็นเส้นตรงจะได้เวลาที่น้อยกว่าจริง แล้วหน้าตรวจก่อนบินจะสรุปว่า
      แบตพอทั้งที่ไม่พอ
    */
    const rAltRaw = Number(returnAlt);
    const rAlt = Number.isFinite(rAltRaw) && rAltRaw > 0 ? rAltRaw : lastAlt;

    // ไต่/ร่วงจากความสูงจุดสุดท้ายไปความสูงขากลับ
    const dz = rAlt - lastAlt;
    if (dz > 0) returnSeconds += dz / prof.climbSpeed;
    else if (dz < 0) returnSeconds += -dz / prof.descentSpeed;

    const legs = [points[n - 1], ...(Array.isArray(returnPath) ? returnPath : [])];
    if (station) legs.push(station);

    for (let i = 0; i < legs.length - 1; i += 1) {
      const d = distanceM(legs[i], legs[i + 1]);
      if (Number.isFinite(d) && d > 0) {
        returnSeconds += d / v;
        distance += d;
      }
    }

    const hAltRaw = Number(stationHoverAlt);
    const hAlt = Number.isFinite(hAltRaw) && hAltRaw > 0 ? hAltRaw : rAlt;

    // ร่วงลงมาที่ระดับลอยรอเหนือสถานี + เวลาที่ลอยรอ
    if (rAlt > hAlt) returnSeconds += (rAlt - hAlt) / prof.descentSpeed;
    returnSeconds += Math.max(0, Number(stationHoverSec) || 0);

    landSeconds = landingTime(station ? hAlt : Math.max(num(prof.rtlAlt, 15), lastAlt), prof);
  }

  const seconds = takeoffSeconds + cruiseSeconds + climbSeconds + returnSeconds + landSeconds;

  return {
    seconds,
    takeoffSeconds,
    cruiseSeconds,
    climbSeconds,
    returnSeconds,
    landSeconds,
    slowCorners,
    distance,
    climbM,
    descentM,
    speed: v,
    speedKmh: Math.round(v * 3.6 * 10) / 10,
    usable: true,
  };
}

/**
 * เวลาลงจอดจากความสูงหนึ่ง
 *
 * ArduCopter ร่วงเร็วจนถึง LAND_ALT_LOW (ปริยาย 10 ม.) แล้วค่อยชะลอเหลือ
 * LAND_SPEED ตลอดช่วงสุดท้าย  ช่วงสุดท้ายนี่แหละที่กินเวลาจริง
 */
function landingTime(fromAlt, prof) {
  const alt = Math.max(0, Number(fromAlt) || 0);
  const slowFrom = 10;
  const fast = Math.max(0, alt - slowFrom);
  const slow = Math.min(alt, slowFrom);
  return fast / prof.descentSpeed + slow / prof.landSpeed;
}

/**
 * ภารกิจนี้บินจบในแบตหนึ่งก้อนไหม
 *
 * @param {number} seconds        เวลาที่ประมาณได้
 * @param {number} flightTimeMin  เวลาบินที่แบตหนึ่งก้อนทำได้จริง (นาที)
 * @param {number} reservePercent กันไว้เป็นสำรอง (%)
 */
export function batteryCheck(seconds, flightTimeMin = DRONE_DEFAULTS.flightTimeMin,
  reservePercent = DRONE_DEFAULTS.reservePercent) {
  const capacity = Math.max(0, Number(flightTimeMin) || 0) * 60;
  const reserve = Math.min(90, Math.max(0, Number(reservePercent) || 0)) / 100;
  const usable = capacity * (1 - reserve);
  if (usable <= 0) return { batteries: 0, usableSeconds: 0, fits: true, usedPercent: 0 };

  return {
    usableSeconds: usable,
    batteries: Math.ceil(seconds / usable),
    fits: seconds <= usable,
    usedPercent: Math.round((seconds / usable) * 100),
  };
}

/** สรุปเวลารวมแบบคร่าว ๆ เป็นนาที (ปัดขึ้นเสมอ ไม่ให้ประมาณต่ำกว่าจริง) */
export function formatApprox(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 นาที';
  const m = Math.ceil(seconds / 60);
  if (m < 60) return `${m} นาที`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} ชม. ${rest} นาที` : `${h} ชม.`;
}

/** จัดรูปวินาทีให้อ่านง่าย */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 วิ.';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} ชม. ${m} น.`;
  if (m > 0) return `${m} น. ${sec} วิ.`;
  return `${sec} วิ.`;
}
