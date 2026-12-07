// ==========================================
// เส้นทางกลับฐาน — สถิติและด่านตรวจ
// ==========================================
//
// แยกออกมาจาก hook เพราะทั้งภารกิจสำรวจ (useMissionPlan) และภารกิจส่งของ
// (useDeliveryPlan) ใช้ตรรกะเดียวกันทั้งหมด  ถ้าปล่อยให้แต่ละ hook เขียนเอง
// วันหนึ่งจะแก้ด่านตรวจที่หนึ่งแล้วอีกที่ยังปล่อยภารกิจที่ลงผิดจุดออกไปได้
import { distanceM, pathLengthM } from './geo.js';
import { countObstacleCrossings } from './simplify.js';

/** ระยะที่ถือว่า "ปลายเส้นทางกลับยังไม่ถึงสถานี" (เมตร) */
export const STATION_GAP_WARN_M = 150;

/** ขาแรกจากจุด END ที่ยาวเกินนี้ถือว่าเริ่มวาดไกลเกินไป (เมตร) */
export const LEAD_IN_WARN_M = 150;

/**
 * ต่อเส้นทางกลับฐานให้ครบทั้งเส้น ตั้งแต่จุด END ของภารกิจจนถึงสถานี
 *
 * ขาแรก (จุดสุดท้ายของภารกิจ -> จุดแรกที่วาด) เป็นขาที่โดรนบินจริงเสมอ
 * แต่ผู้ใช้ไม่ได้วาดมันเอง เพราะการวาดเริ่มจากคลิกแรกบนแผนที่
 *
 * ถ้าไม่นับขานี้เข้าไปด้วย จะเกิดสองปัญหา
 *   · ระยะทางขากลับที่โชว์น้อยกว่าจริง
 *   · ด่านตรวจเขตห้ามบินมองไม่เห็นขานี้ ทั้งที่มันเป็นขายาวที่สุดได้ง่าย ๆ
 *     (ผู้ใช้มักคลิกจุดแรกตรงที่ต้องเริ่มอ้อม ซึ่งอยู่ห่างจาก END พอสมควร)
 *
 * @param {Array<[number,number]>} returnPath  จุดที่ผู้ใช้วาด
 * @param {[number,number]|null} station       จุดลงจอด
 * @param {[number,number]|null} missionEnd    จุดสุดท้ายของภารกิจ
 */
export function fullReturnPath(returnPath, station, missionEnd = null) {
  const path = Array.isArray(returnPath) ? returnPath : [];
  const out = [];
  if (missionEnd && Number.isFinite(missionEnd[0])) out.push(missionEnd);
  path.forEach((p) => out.push(p));
  if (station) out.push(station);
  return out;
}

/**
 * ระยะทางของเส้นทางกลับฐาน — ตั้งแต่จุด END จนถึงสถานี
 *
 * @param {Array<[number,number]>} returnPath
 * @param {[number,number]|null} station
 * @param {[number,number]|null} missionEnd
 */
export function returnPathStats(returnPath, station, missionEnd = null) {
  const path = Array.isArray(returnPath) ? returnPath : [];
  const full = fullReturnPath(path, station, missionEnd);
  return {
    points: path.length,
    distance: pathLengthM(full),
    // ขาแรกจาก END ที่ผู้ใช้ไม่ได้วาดเอง — เอาไว้เตือนถ้ามันยาวผิดปกติ
    leadInM: missionEnd && path.length > 0 ? distanceM(missionEnd, path[0]) : 0,
  };
}

/**
 * ตรวจเส้นทางกลับฐาน
 *
 * ด่านนี้จำเป็นเพราะผู้ใช้เลือกโหมด "กลับตามเส้นทาง" แล้วอาจลืมวาดเส้น
 * หรือลืมปักจุดลงจอด ซึ่งทั้งสองอย่างทำให้ระบบถอยไปใช้ RTL เงียบ ๆ —
 * คือพฤติกรรมที่ผู้ใช้เลือกโหมดนี้เพื่อหลีกเลี่ยงพอดี  และจะรู้ตัวตอนโดรน
 * อยู่บนฟ้าแล้ว
 *
 * @param {object} opts
 * @param {string} opts.endAction                  โหมดปิดท้ายภารกิจ
 * @param {Array<[number,number]>} opts.returnPath เส้นทางกลับที่วาดไว้
 * @param {[number,number]|null} opts.station      จุดลงจอด
 * @param {Array} [opts.obstacles]                 เขตห้ามบิน (รูปที่ขยายระยะเผื่อแล้ว)
 * @param {[number,number]|null} [opts.missionEnd] จุดสุดท้ายของภารกิจ
 */
export function checkReturnPath(opts = {}) {
  const {
    endAction, returnPath = [], station = null, obstacles = [], missionEnd = null,
  } = opts;
  const errors = [];
  const warnings = [];

  if (endAction !== 'path') return { errors, warnings, ok: true };

  const path = Array.isArray(returnPath) ? returnPath : [];

  if (!station) {
    errors.push('เลือกให้กลับตามเส้นทางแล้ว แต่ยังไม่ได้ปักจุดลงจอด — '
      + 'ระบบจะถอยไปใช้ RTL ซึ่งลงที่จุดติดอาวุธ ไม่ใช่แท่นจอด');
  }
  if (path.length === 0) {
    warnings.push('ยังไม่ได้วาดเส้นทางกลับฐาน — โดรนจะบินตรงจากจุดสุดท้าย'
      + 'ไปยังสถานี ซึ่งอาจผ่านสิ่งกีดขวาง');
  }

  /*
    เส้นทางกลับต้องไม่ตัดผ่านเขตห้ามบินเหมือนกับเส้นทางบินปกติ

    ต้องเริ่มตรวจจากจุด END ของภารกิจ ไม่ใช่จากจุดแรกที่ผู้ใช้วาด
    ขาแรกนั้นโดรนบินจริงแต่ผู้ใช้ไม่ได้วาดเอง จึงเป็นขาที่หลุดการตรวจได้ง่าย
    ที่สุด และมักเป็นขาที่ยาวที่สุดของขากลับด้วย
  */
  const full = fullReturnPath(path, station, missionEnd);
  if (full.length >= 2 && obstacles.length > 0) {
    const { count } = countObstacleCrossings(full, obstacles);
    if (count > 0) {
      errors.push(`เส้นทางกลับฐานตัดผ่านเขตห้ามบิน ${count} ช่วง — `
        + 'ลากเส้นใหม่ให้อ้อมก่อน (นับขาแรกจากจุดสุดท้ายของภารกิจด้วย)');
    }
  }

  /*
    ขาแรกจากจุด END ยาวผิดปกติ

    เส้นทางกลับมีไว้ "คุมเส้นทาง" ถ้าขาแรกยาวเป็นกิโล แปลว่าช่วงที่ยาวที่สุด
    ของขากลับเป็นเส้นตรงที่ผู้ใช้ไม่ได้ตั้งใจกำหนด — ซึ่งขัดกับเหตุผลที่เปิด
    โหมดนี้ตั้งแต่แรก
  */
  if (missionEnd && path.length > 0) {
    const lead = distanceM(missionEnd, path[0]);
    if (lead > LEAD_IN_WARN_M) {
      warnings.push(`จุดแรกของเส้นทางกลับอยู่ห่างจุดสุดท้ายของภารกิจ `
        + `${lead.toFixed(0)} ม. — ช่วงนี้โดรนบินเป็นเส้นตรง `
        + 'ถ้าต้องอ้อมอะไรตรงนั้นให้เริ่มวาดใกล้จุดจบภารกิจกว่านี้');
    }
  }

  // จุดสุดท้ายของเส้นทางกลับควรอยู่ใกล้สถานี ไม่งั้นเส้นที่วาดไว้ไม่ได้
  // พาไปถึงสถานีจริง แล้วช่วงสุดท้ายกลายเป็นเส้นตรงที่ไม่ได้ตรวจอะไรเลย
  if (path.length > 0 && station) {
    const gap = distanceM(path[path.length - 1], station);
    if (gap > STATION_GAP_WARN_M) {
      warnings.push(`ปลายเส้นทางกลับอยู่ห่างจุดลงจอด ${gap.toFixed(0)} ม. — `
        + 'ช่วงนี้โดรนจะบินตรงเข้าหาสถานีโดยไม่ผ่านเส้นที่วาดไว้');
    }
  }

  return { errors, warnings, ok: errors.length === 0 };
}
