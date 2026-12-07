// ==========================================
// อ่าน/เขียนไฟล์ภารกิจในรูปแบบเดียวกับ Mission Planner 100%
// ==========================================
//
// อ้างอิงจากซอร์สโค้ดจริงของ Mission Planner ใน mp_src/ :
//
//  1) .waypoints  (QGC WPL 110)
//     mp_src/GCSViews/FlightPlanner.cs  ->  savewaypoints()  บรรทัด ~6110
//     บรรทัด HOME :  "0\t1\t0\t16\t0\t0\t0\t0\t{lat:0.0000000}\t{lng:0.0000000}\t{alt:0.000000}\t1"
//     บรรทัดอื่น  :  "{seq}\t0\t{frame}\t{cmd}\t{p1..p4:0.00000000}\t{lat:0.00000000}\t{lng:0.00000000}\t{alt:0.000000}\t1"
//     สังเกต: HOME ใช้ทศนิยม 7 ตำแหน่งและ p1..p4 เขียนเป็นเลขจำนวนเต็ม "0"
//             ส่วนบรรทัดอื่นใช้ 8 ตำแหน่ง  (ตรงกับ ex_wayoint_v2.waypoints)
//
//  2) .mission  (Mission JSON)
//     mp_src/ExtLibs/Utilities/MissionFile.cs -> MissionFile.ConvertFromLocationwps()
//     mp_src/ExtLibs/Utilities/locationwp.cs  -> operator MissionFile.Item(Locationwp)
//     ลำดับ params = [p1, p2, p3, p4, lat, lng, alt]
//     plannedHomePosition = params.Skip(4) = [lat, lng, alt]
//     JSON ใช้ Newtonsoft Formatting.Indented = ย่อหน้า 2 ช่อง
//     ลำดับคีย์ต้องตรงตามลำดับ property ในคลาส C#
//
// อ่านไฟล์ได้ทั้งสองแบบ ทำให้ไฟล์ที่ export จากเว็บนี้เปิดใน Mission Planner ได้
// และไฟล์ที่ save จาก Mission Planner ก็เปิดในเว็บนี้ได้เช่นกัน

import {
  DRONE_DEFAULTS, MAV_CMD, MAV_FRAME_GLOBAL, MAV_FRAME_GLOBAL_RELATIVE_ALT,
} from '../config.js';

// ------------------------------------------------------------------
// โครงสร้างกลาง (เทียบเท่า Locationwp ของ Mission Planner)
// ------------------------------------------------------------------

/**
 * @typedef {object} MissionItem
 * @property {number} seq
 * @property {number} frame
 * @property {number} command
 * @property {number} current
 * @property {number} autocontinue
 * @property {number} p1
 * @property {number} p2
 * @property {number} p3
 * @property {number} p4
 * @property {number} lat
 * @property {number} lng
 * @property {number} alt
 */

export function makeItem(over = {}) {
  return {
    seq: 0,
    frame: MAV_FRAME_GLOBAL_RELATIVE_ALT,
    command: MAV_CMD.NAV_WAYPOINT,
    current: 0,
    autocontinue: 1,
    p1: 0,
    p2: 0,
    p3: 0,
    p4: 0,
    lat: 0,
    lng: 0,
    alt: 0,
    ...over,
  };
}

/**
 * สร้างรายการภารกิจของโดรนจากลิสต์พิกัดและความสูง
 *
 * โครงสร้างที่ได้ (ตรงกับที่ Mission Planner สร้างให้ ArduCopter)
 * -----------------------------------------------------------
 *   seq 0        HOME              frame 0 (GLOBAL), cmd 16, current 1
 *   seq 1        NAV_TAKEOFF       cmd 22 — ถ้าเปิด autoTakeoff
 *   seq ...      DO_CHANGE_SPEED   cmd 178 — ถ้ากำหนดความเร็วภารกิจไว้
 *   seq ...      DO_SET_CAM_TRIGG_DIST cmd 206 — ถ้าเปิดถ่ายภาพตามระยะ
 *   seq ...      NAV_WAYPOINT      cmd 16 พร้อมความสูงรายจุด
 *   seq สุดท้าย   RTL (20) หรือ LAND (21) ตามที่เลือก
 *
 * ทำไม NAV_TAKEOFF ต้องเป็นรายการแรกเสมอ
 * -------------------------------------
 * ArduCopter ในโหมด AUTO จะไม่ยอมออกตัวจากพื้นถ้ารายการแรกไม่ใช่ NAV_TAKEOFF
 * ภารกิจที่มีแต่ waypoint จึงต้องยกโดรนขึ้นด้วยมือก่อน (โหมด LOITER แล้วสลับ
 * เป็น AUTO) ซึ่งไม่ใช่สิ่งที่คนกดปุ่ม "เริ่มภารกิจ" คาดหวัง
 * ระบบเดิมเป็นรถ ปัญหานี้จึงไม่มี — เป็นเรื่องที่ต้องเพิ่มมาสำหรับโดรนโดยเฉพาะ
 *
 * @param {Array<[number,number]>} points  พิกัด [lat,lng]
 * @param {object} opts
 * @param {[number,number]|null} opts.home  ตำแหน่ง HOME จริงของโดรน
 * @param {number} opts.homeAlt             ความสูง HOME (AMSL)
 * @param {number[]|number} opts.altitudes  ความสูงรายจุด (เมตร) หรือค่าเดียวใช้ทุกจุด
 * @param {number} opts.frame               เฟรมความสูงของ waypoint
 * @param {boolean} opts.autoTakeoff        ใส่ NAV_TAKEOFF เป็นรายการแรก
 * @param {number} opts.takeoffAlt          ความสูงตอนบินขึ้น (เมตร)
 * @param {string} opts.endAction           'rtl' | 'land' | 'hold' | 'path'
 * @param {number|null} opts.missionSpeed   ความเร็วภารกิจ (ม./วิ) null = ไม่กำหนด
 * @param {number|null} opts.camTriggerDist ระยะกดชัตเตอร์ (เมตร) null = ไม่ถ่าย
 * @param {Array<[number,number]>} opts.returnPath  เส้นทางกลับฐานที่วาดเอง
 * @param {number} opts.returnAlt           ความสูงตอนบินกลับ (เมตร)
 * @param {[number,number]|null} opts.station  จุดลงจอดจริง
 * @param {number} opts.stationHoverAlt     ความสูงที่ลอยนิ่งเหนือสถานีก่อนลง
 * @param {number} opts.stationHoverSec     ลอยนิ่งเหนือสถานีกี่วินาทีก่อนลง
 * @returns {MissionItem[]}
 */
export function buildMissionItems(points, opts = {}) {
  const {
    home = null,
    homeAlt = 0,
    altitudes = DRONE_DEFAULTS.cruiseAlt,
    frame = MAV_FRAME_GLOBAL_RELATIVE_ALT,
    autoTakeoff = true,
    takeoffAlt = DRONE_DEFAULTS.takeoffAlt,
    endAction = 'rtl',
    missionSpeed = null,
    camTriggerDist = null,
    returnPath = [],
    returnAlt = null,
    station = null,
    stationHoverAlt = null,
    stationHoverSec = 0,
  } = opts;

  const pts = points || [];
  const altAt = (i) => {
    const v = Array.isArray(altitudes) ? altitudes[i] : altitudes;
    const n = Number(v);
    return Number.isFinite(n) ? n : DRONE_DEFAULTS.cruiseAlt;
  };

  const items = [];
  const homePt = home && home[0] ? home : pts[0] || [0, 0];

  // seq 0 = HOME  (Mission Planner: home.frame = MAV_FRAME.GLOBAL, home.id = WAYPOINT)
  items.push(
    makeItem({
      seq: 0,
      frame: MAV_FRAME_GLOBAL,
      command: MAV_CMD.NAV_WAYPOINT,
      current: 1,
      lat: homePt[0],
      lng: homePt[1],
      alt: homeAlt,
    })
  );

  const push = (over) => items.push(makeItem({ seq: items.length, ...over }));

  /**
   * ไม่มีจุดบิน = ไม่มีภารกิจ คืนแค่ HOME
   *
   * ถ้าใส่ NAV_TAKEOFF กับ RTL ให้ตามค่าปริยาย จะได้ภารกิจที่สั่งให้โดรน
   * บินขึ้นแล้วกลับลงมาทันทีโดยไม่ไปไหน ซึ่งไม่ใช่สิ่งที่ใครตั้งใจ และเป็น
   * คำสั่งที่ทำให้ใบพัดหมุนจริง — อันตรายกว่าการคืนภารกิจเปล่ามาก
   */
  if (pts.length === 0) return items;

  if (autoTakeoff) {
    // NAV_TAKEOFF ของ Copter: p1 = มุมพิทช์ขั้นต่ำ (ใช้กับปีกตรึง Copter ไม่สนใจ)
    // lat/lng = 0 หมายถึง "ไต่ขึ้นตรง ๆ ตรงจุดที่ยืนอยู่" ซึ่งเป็นสิ่งที่ต้องการ
    push({
      frame,
      command: MAV_CMD.NAV_TAKEOFF,
      lat: 0,
      lng: 0,
      alt: Number(takeoffAlt) || DRONE_DEFAULTS.takeoffAlt,
    });
  }

  // ความเร็วภารกิจ — ตั้งครั้งเดียวหลังบินขึ้น มีผลกับทุกขาถัดไป
  // p1 = 1 (ground speed) · p2 = ความเร็ว (ม./วิ) · p3 = -1 คือไม่แตะคันเร่ง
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

  // ถ่ายภาพอัตโนมัติตามระยะทาง — หัวใจของงานสำรวจทางอากาศ
  // p1 = ระยะเป็นเมตร (0 = ปิด)
  if (camTriggerDist != null && Number(camTriggerDist) > 0) {
    push({
      frame,
      command: MAV_CMD.DO_SET_CAM_TRIGG_DIST,
      p1: Number(camTriggerDist),
      lat: 0,
      lng: 0,
      alt: 0,
    });
  }

  pts.forEach((pt, i) => {
    push({
      frame,
      command: MAV_CMD.NAV_WAYPOINT,
      lat: pt[0],
      lng: pt[1],
      alt: altAt(i),
    });
  });

  // ปิดกล้องก่อนจบภารกิจ ไม่งั้นชัตเตอร์จะลั่นต่อระหว่างบินกลับฐาน
  if (camTriggerDist != null && Number(camTriggerDist) > 0) {
    push({
      frame,
      command: MAV_CMD.DO_SET_CAM_TRIGG_DIST,
      p1: 0,
      lat: 0,
      lng: 0,
      alt: 0,
    });
  }

  appendMissionEnding(items, {
    frame,
    endAction,
    returnPath,
    returnAlt,
    station,
    stationHoverAlt,
    stationHoverSec,
    lastPoint: pts[pts.length - 1] || null,
    lastAlt: altAt(Math.max(0, pts.length - 1)),
  });

  return items;
}

/**
 * ต่อท้ายภารกิจด้วยคำสั่งกลับฐาน/ลงจอด
 *
 * แยกออกมาเป็นฟังก์ชันของตัวเอง เพราะทั้งภารกิจสำรวจและภารกิจส่งของต้องใช้
 * ตรรกะชุดเดียวกันเป๊ะ ๆ  ถ้าปล่อยให้แต่ละที่เขียนเอง วันหนึ่งจะแก้ที่เดียว
 * แล้วอีกที่ยังลงผิดจุดอยู่ ซึ่งเป็นบั๊กที่รู้ตัวตอนโดรนร่วงแล้ว
 *
 * ---- ทำไมมีโหมด 'path' นอกจาก RTL ----
 *
 * RTL ของ ArduCopter ไต่ขึ้น RTL_ALT แล้วบิน "เส้นตรง" กลับ HOME เสมอ
 * ถ้าระหว่างทางมีเสาส่งไฟฟ้า ต้นไม้สูง หรืออาคารที่สูงกว่า RTL_ALT
 * โดรนจะบินชนโดยที่บอร์ดไม่รู้เลย — ArduPilot ไม่มีข้อมูลสิ่งกีดขวางใด ๆ
 * และไม่มีทางรู้ว่าเราวาดเขตห้ามบินไว้ตรงไหนบนหน้าเว็บ
 *
 * อีกเรื่องคือ RTL ลงที่ "HOME" ซึ่งคือจุดที่โดรนติดอาวุธ ไม่ใช่จุดที่เรา
 * อยากให้ลง  ถ้าติดอาวุธห่างจากแท่นจอดไปสิบเมตร มันก็ลงห่างไปสิบเมตร
 *
 * โหมด 'path' จึงต่อ waypoint ตามเส้นที่ผู้ใช้ลากเอง แล้วจบด้วย
 * ลอยนิ่งเหนือสถานี -> ลงจอดที่พิกัดสถานี  ซึ่งคุมได้ทั้งเส้นทางและจุดลง
 *
 * @param {MissionItem[]} items  รายการที่จะต่อท้าย (แก้ไขในที่)
 * @param {object} opts
 * @param {[number,number]|null} opts.lastPoint จุดสุดท้ายของภารกิจ (ใช้กับ 'land')
 * @param {number} opts.lastAlt  ความสูงของจุดสุดท้าย (ใช้เป็นค่าสำรองของขากลับ)
 * @returns {MissionItem[]} items ตัวเดิม
 */
export function appendMissionEnding(items, opts = {}) {
  const {
    frame = MAV_FRAME_GLOBAL_RELATIVE_ALT,
    endAction = 'rtl',
    returnPath = [],
    returnAlt = null,
    station = null,
    stationHoverAlt = null,
    stationHoverSec = 0,
    lastPoint = null,
    lastAlt = DRONE_DEFAULTS.cruiseAlt,
  } = opts;

  const push = (over) => items.push(makeItem({ seq: items.length, ...over }));

  const rAlt = Number(returnAlt);
  const returnAltitude = Number.isFinite(rAlt) && rAlt > 0 ? rAlt : lastAlt;

  if (endAction === 'path' && Array.isArray(returnPath) && returnPath.length > 0) {
    returnPath.forEach((pt) => {
      push({
        frame,
        command: MAV_CMD.NAV_WAYPOINT,
        lat: pt[0],
        lng: pt[1],
        alt: returnAltitude,
      });
    });
  }

  if (endAction === 'path') {
    if (station) {
      /*
        ลอยนิ่งเหนือสถานีก่อนลง

        ให้ตัวควบคุมมีเวลาทำให้ตำแหน่งนิ่งก่อนเริ่มลง ไม่งั้นโดรนจะเริ่มลง
        ทั้งที่ยังไถลอยู่ แล้วลงเยื้องจากแท่นจอดไปหลายเมตร
        (ใช้ NAV_LOITER_TIME: p1 = วินาทีที่ให้ลอยรอ)
      */
      const hoverAlt = Number(stationHoverAlt);
      const hAlt = Number.isFinite(hoverAlt) && hoverAlt > 0 ? hoverAlt : returnAltitude;
      const hoverSec = Math.max(0, Number(stationHoverSec) || 0);

      if (hoverSec > 0) {
        push({
          frame,
          command: MAV_CMD.NAV_LOITER_TIME,
          p1: hoverSec,
          lat: station[0],
          lng: station[1],
          alt: hAlt,
        });
      } else {
        push({
          frame,
          command: MAV_CMD.NAV_WAYPOINT,
          lat: station[0],
          lng: station[1],
          alt: hAlt,
        });
      }

      push({ frame, command: MAV_CMD.NAV_LAND, lat: station[0], lng: station[1], alt: 0 });
    } else {
      // ไม่ได้ปักจุดสถานีไว้ — ถอยไปใช้ RTL ดีกว่าปล่อยให้ภารกิจจบกลางอากาศ
      // แล้วโดรนค้างลอยจนแบตหมด
      push({ frame, command: MAV_CMD.NAV_RETURN_TO_LAUNCH, lat: 0, lng: 0, alt: 0 });
    }
  } else if (endAction === 'rtl') {
    push({ frame, command: MAV_CMD.NAV_RETURN_TO_LAUNCH, lat: 0, lng: 0, alt: 0 });
  } else if (endAction === 'land') {
    // ลงตรงจุดสุดท้ายของเส้นทาง — ระบุพิกัดไว้ชัดเจนดีกว่าปล่อยเป็น 0
    // เพราะ LAND ที่ lat/lng = 0 แปลว่า "ลงตรงที่อยู่ตอนนี้" ซึ่งขึ้นกับว่า
    // โดรนดริฟต์ไปไหนแล้วตอนถึงคำสั่ง
    push({
      frame,
      command: MAV_CMD.NAV_LAND,
      lat: lastPoint ? lastPoint[0] : 0,
      lng: lastPoint ? lastPoint[1] : 0,
      alt: 0,
    });
  }

  return items;
}

/** ดึงเฉพาะพิกัดของคำสั่งที่มีตำแหน่ง (ข้าม HOME) ออกมาเป็น [lat,lng][] */
export function itemsToPoints(items, { skipHome = true } = {}) {
  const out = [];
  items.forEach((it, i) => {
    if (skipHome && i === 0) return;
    if (it.command !== MAV_CMD.NAV_WAYPOINT) return;
    if (!it.lat && !it.lng) return;
    out.push([it.lat, it.lng]);
  });
  return out;
}

/**
 * แกะภารกิจกลับเป็นแผนงานของโดรน — พิกัด ความสูง และคำสั่งปิดท้าย
 *
 * ตัวนำเข้าไฟล์เดิมทิ้งความสูงไปทั้งหมด เพราะของรถไม่ได้ใช้  ของโดรนทิ้งไม่ได้
 * ไฟล์ที่นำเข้ามาจึงต้องได้ความสูงเดิมกลับมาครบ ไม่งั้นเปิดภารกิจเก่าขึ้นมา
 * แล้วอัปโหลดใหม่ โดรนจะบินคนละความสูงกับที่วางแผนไว้
 *
 * @returns {{points:Array<[number,number]>, altitudes:number[],
 *            takeoffAlt:number|null, endAction:string, frame:number|null,
 *            landAt:[number,number]|null, loiterAt:[number,number]|null}}
 */
export function itemsToPlan(items, { skipHome = true } = {}) {
  const points = [];
  const altitudes = [];
  let takeoffAlt = null;
  let endAction = 'hold';
  let frame = null;
  let landAt = null;
  let loiterAt = null;

  (items || []).forEach((it, i) => {
    if (skipHome && i === 0) return;
    if (it.command === MAV_CMD.NAV_TAKEOFF) {
      takeoffAlt = it.alt;
      return;
    }
    if (it.command === MAV_CMD.NAV_RETURN_TO_LAUNCH) {
      endAction = 'rtl';
      return;
    }
    if (it.command === MAV_CMD.NAV_LAND) {
      endAction = 'land';
      landAt = [it.lat, it.lng];
      return;
    }
    // จุดลอยรอมีเฉพาะในโหมดกลับฐานตามเส้นทาง (ใช้เป็นจุดลอยเหนือสถานี)
    if (it.command === MAV_CMD.NAV_LOITER_TIME) {
      loiterAt = [it.lat, it.lng];
      return;
    }
    if (it.command !== MAV_CMD.NAV_WAYPOINT) return;
    if (!it.lat && !it.lng) return;
    points.push([it.lat, it.lng]);
    altitudes.push(Number(it.alt) || 0);
    if (frame === null) frame = it.frame;
  });

  /*
    ลอยรอแล้วลงที่พิกัดเดียวกัน = ภารกิจที่จบด้วย "กลับฐานตามเส้นทาง"

    ข้อจำกัดที่ต้องรู้: ไฟล์ภารกิจไม่ได้แยกว่า waypoint ไหนเป็น "เส้นทางบิน"
    และไหนเป็น "เส้นทางกลับฐาน" — ทั้งคู่เป็น NAV_WAYPOINT เหมือนกันหมด
    ตอนนำเข้ากลับมาจึงรวมเป็นเส้นทางเดียว ผู้ใช้ต้องแยกเองถ้าอยากแก้
    (จุดสถานีกับความสูงลอยรอยังได้กลับมาครบ)
  */
  if (loiterAt && landAt
    && Math.abs(loiterAt[0] - landAt[0]) < 1e-7
    && Math.abs(loiterAt[1] - landAt[1]) < 1e-7) {
    endAction = 'path';
  }

  return { points, altitudes, takeoffAlt, endAction, frame, landAt, loiterAt };
}

// ------------------------------------------------------------------
// 1) QGC WPL 110  (.waypoints / .txt)
// ------------------------------------------------------------------

const f7 = (v) => Number(v).toFixed(7);
const f8 = (v) => Number(v).toFixed(8);
const f6 = (v) => Number(v).toFixed(6);

/**
 * เขียนไฟล์ .waypoints ให้ตรงกับ Mission Planner ทุกตัวอักษร
 * @param {MissionItem[]} items  รายการที่ index 0 ต้องเป็น HOME
 * @returns {string}
 */
export function writeWaypointsFile(items) {
  if (!items || items.length === 0) return 'QGC WPL 110\n';

  const lines = ['QGC WPL 110'];

  // บรรทัด HOME - Mission Planner เขียน p1..p4 เป็นเลข "0" ตรง ๆ และ lat/lng 7 ตำแหน่ง
  const h = items[0];
  lines.push(['0', '1', '0', '16', '0', '0', '0', '0', f7(h.lat), f7(h.lng), f6(h.alt), '1'].join('\t'));

  for (let i = 1; i < items.length; i++) {
    const it = items[i];
    lines.push(
      [
        String(i),
        '0',
        String(it.frame),
        String(it.command),
        f8(it.p1),
        f8(it.p2),
        f8(it.p3),
        f8(it.p4),
        f8(it.lat),
        f8(it.lng),
        f6(it.alt),
        '1',
      ].join('\t')
    );
  }

  return lines.join('\n') + '\n';
}

/**
 * อ่านไฟล์ .waypoints (ตรรกะเดียวกับ WaypointFile.ReadWaypointFile ของ Mission Planner)
 * @returns {MissionItem[]}
 */
export function readWaypointsFile(text) {
  const lines = text.split(/\r?\n/);
  if (!lines[0] || !lines[0].includes('QGC WPL')) {
    throw new Error('ไฟล์ไม่ถูกต้อง: ไม่พบหัวไฟล์ "QGC WPL"');
  }

  const items = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    const c = line.split(/[\t ,]+/).filter((s) => s !== '');
    if (c.length <= 9) continue;

    // ถ้าไฟล์ไม่ได้เริ่มที่ seq 0 ให้แทรก HOME เปล่า (เหมือน Mission Planner)
    if (items.length === 0 && c[0] !== '0') items.push(makeItem({ seq: 0, frame: MAV_FRAME_GLOBAL }));

    items.push(
      makeItem({
        seq: items.length,
        current: parseInt(c[1], 10) || 0,
        frame: parseInt(c[2], 10) || 0,
        command: parseInt(c[3], 10) || 0,
        p1: parseFloat(c[4]) || 0,
        p2: parseFloat(c[5]) || 0,
        p3: parseFloat(c[6]) || 0,
        p4: parseFloat(c[7]) || 0,
        lat: parseFloat(c[8]) || 0,
        lng: parseFloat(c[9]) || 0,
        alt: parseFloat(c[10]) || 0,
        autocontinue: c.length > 11 ? parseInt(c[11], 10) || 0 : 1,
      })
    );
  }
  return items;
}

// ------------------------------------------------------------------
// 2) Mission JSON  (.mission)
// ------------------------------------------------------------------

/**
 * สร้าง object ตรงตามคลาส MissionFile.RootObject ของ Mission Planner
 * ลำดับคีย์และค่า null ทุกตัวถูกไล่ให้ตรงกับไฟล์ที่ Mission Planner เขียนออกมา
 * (เทียบกับ ex_wayoint.mission)
 */
export function buildMissionJson(items, { frame = MAV_FRAME_GLOBAL_RELATIVE_ALT } = {}) {
  const home = items[0] || makeItem();

  const toItem = (it) => ({
    autoContinue: false, // Mission Planner ไม่ได้เซ็ตค่านี้ -> default(bool) = false
    command: it.command,
    doJumpId: 0, // = Locationwp._seq ซึ่งเป็น 0 เมื่อสร้างจาก UI
    frame,
    params: [it.p1, it.p2, it.p3, it.p4, it.lat, it.lng, it.alt],
    type: null,
    TransectStyleComplexItem: null,
    angle: null,
    complexItemType: null,
    entryLocation: null,
    flyAlternateTransects: null,
    polygon: null,
    splitConcavePolygons: null,
    version: null,
  });

  return {
    fileType: null,
    geoFence: null,
    groundStation: 'MissionPlanner',
    mission: {
      cruiseSpeed: 0,
      firmwareType: 0,
      hoverSpeed: 0,
      items: items.slice(1).map(toItem), // ข้าม HOME (Mission Planner ทำแบบเดียวกัน)
      plannedHomePosition: [home.lat, home.lng, home.alt],
      vehicleType: 0,
      version: 0,
    },
    rallyPoints: null,
    version: 1,
  };
}

// C# (Newtonsoft) เขียน double ที่มีค่าเป็นจำนวนเต็มด้วย ".0" ต่อท้ายเสมอ เช่น 20.0 / 0.0
// ส่วน int เขียนเป็น 20 เฉย ๆ  ต้องแยกให้ถูกไม่งั้นไฟล์จะไม่ตรงกับของ Mission Planner
// นอกจากนี้ Newtonsoft ใช้ format "R" (round-trip) ของ .NET ซึ่งลองพิมพ์ 15 หลักนัยสำคัญก่อน
// ถ้าอ่านกลับแล้วไม่ได้ค่าเดิมจึงใช้ 17 หลัก  ต่างจาก JS ที่พิมพ์สั้นที่สุดเสมอ
// (เช่น float 0.462f -> double  .NET เขียน 0.46200001239776611 แต่ JS เขียน 0.4620000123977661)
const trimZeros = (s) => (s.includes('e') || s.includes('E') ? s : s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''));

const csDouble = (v) => {
  const n = Number(v) || 0;
  if (Number.isInteger(n)) return n.toFixed(1);
  const s15 = trimZeros(n.toPrecision(15));
  if (Number(s15) === n) return s15;
  return trimZeros(n.toPrecision(17));
};

/**
 * เขียนไฟล์ .mission
 * ใช้ตัว serializer เองแทน JSON.stringify เพื่อให้ตัวเลขในฟิลด์ที่ C# ประกาศเป็น
 * double (params, plannedHomePosition) ออกมาเป็น "20.0" เหมือน Newtonsoft
 * ย่อหน้า 2 ช่อง = Formatting.Indented
 */
export function writeMissionFile(items, opts) {
  const root = buildMissionJson(items, opts);
  const pad = (n) => '  '.repeat(n);

  const doubleArray = (arr, d) =>
    '[\n' + arr.map((v) => pad(d + 1) + csDouble(v)).join(',\n') + '\n' + pad(d) + ']';

  const scalar = (v) => (v === null || v === undefined ? 'null' : JSON.stringify(v));

  const itemBlock = (it, d) => {
    const keys = Object.keys(it);
    const body = keys
      .map((k) => {
        const val = k === 'params' ? doubleArray(it[k], d + 1) : scalar(it[k]);
        return `${pad(d + 1)}${JSON.stringify(k)}: ${val}`;
      })
      .join(',\n');
    return '{\n' + body + '\n' + pad(d) + '}';
  };

  const m = root.mission;
  const itemsBlock =
    m.items.length === 0
      ? '[]'
      : '[\n' + m.items.map((it) => pad(3) + itemBlock(it, 3)).join(',\n') + '\n' + pad(2) + ']';

  return (
    '{\n' +
    `${pad(1)}"fileType": ${scalar(root.fileType)},\n` +
    `${pad(1)}"geoFence": ${scalar(root.geoFence)},\n` +
    `${pad(1)}"groundStation": ${scalar(root.groundStation)},\n` +
    `${pad(1)}"mission": {\n` +
    `${pad(2)}"cruiseSpeed": ${m.cruiseSpeed},\n` +
    `${pad(2)}"firmwareType": ${m.firmwareType},\n` +
    `${pad(2)}"hoverSpeed": ${m.hoverSpeed},\n` +
    `${pad(2)}"items": ${itemsBlock},\n` +
    `${pad(2)}"plannedHomePosition": ${doubleArray(m.plannedHomePosition, 2)},\n` +
    `${pad(2)}"vehicleType": ${m.vehicleType},\n` +
    `${pad(2)}"version": ${m.version}\n` +
    `${pad(1)}},\n` +
    `${pad(1)}"rallyPoints": ${scalar(root.rallyPoints)},\n` +
    `${pad(1)}"version": ${root.version}\n` +
    '}'
  );
}

/** อ่านไฟล์ .mission -> MissionItem[] (index 0 = HOME) */
export function readMissionFile(text) {
  const root = JSON.parse(text);
  if (!root || !root.mission) throw new Error('ไฟล์ .mission ไม่ถูกต้อง');

  const items = [];
  const hp = root.mission.plannedHomePosition || [0, 0, 0];
  items.push(
    makeItem({
      seq: 0,
      frame: MAV_FRAME_GLOBAL,
      command: MAV_CMD.NAV_WAYPOINT,
      current: 1,
      lat: hp[0] || 0,
      lng: hp[1] || 0,
      alt: hp[2] || 0,
    })
  );

  const pushSimple = (mi) => {
    const p = mi.params || [];
    items.push(
      makeItem({
        seq: items.length,
        frame: mi.frame ?? MAV_FRAME_GLOBAL_RELATIVE_ALT,
        command: mi.command ?? MAV_CMD.NAV_WAYPOINT,
        p1: p[0] || 0,
        p2: p[1] || 0,
        p3: p[2] || 0,
        p4: p[3] || 0,
        lat: p[4] || 0,
        lng: p[5] || 0,
        alt: p[6] || 0,
      })
    );
  };

  (root.mission.items || []).forEach((mi) => {
    // ComplexItem (Survey ของ QGroundControl) เก็บ waypoint จริงไว้ข้างใน
    if (mi.type === 'ComplexItem' && mi.TransectStyleComplexItem?.Items) {
      mi.TransectStyleComplexItem.Items.forEach(pushSimple);
      return;
    }
    pushSimple(mi);
  });

  return items;
}

// ------------------------------------------------------------------
// ตัวช่วยเลือกฟอร์แมตอัตโนมัติจากชื่อไฟล์
// ------------------------------------------------------------------

export function parseMissionText(filename, text) {
  const name = (filename || '').toLowerCase();
  if (name.endsWith('.mission') || text.trimStart().startsWith('{')) return readMissionFile(text);
  return readWaypointsFile(text);
}

export function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
