// ==========================================
// ภารกิจส่งของ — บินไปจุดส่ง ปล่อยของ แล้วไปจุดถัดไป
// ==========================================
//
// ต่างจากภารกิจสำรวจอย่างไร
// -----------------------
// ภารกิจสำรวจสนใจ "เส้นทาง" — บินกวาดให้ทั่วพื้นที่ ทุกจุดเท่ากันหมด
// ภารกิจส่งของสนใจ "จุด" — แต่ละจุดคือปลายทางหนึ่งที่ต้องทำอะไรบางอย่างตรงนั้น
// ระยะทางระหว่างจุดเป็นแค่ค่าใช้จ่าย ไม่ใช่เป้าหมาย
//
// ผลคือโครงสร้างภารกิจต่างกันทั้งหมด  ของสำรวจคือ waypoint เรียงกันยาว ๆ
// ของส่งของคือ "บล็อกการส่ง" ต่อกัน แต่ละบล็อกมีสี่ช่วง
//
//   1. เข้าใกล้      บินถึงเหนือจุดส่งที่ความสูงเดินทาง (ยังไม่ลด)
//   2. ลดระดับ+นิ่ง  ลงมาที่ความสูงปล่อยของ แล้วลอยรอให้ตำแหน่งนิ่ง
//   3. ปล่อยของ      เซอร์โว / กริปเปอร์ / PAYLOAD_PLACE / ลงจอด / คนรับเอง
//   4. ไต่ออก        กลับขึ้นความสูงเดินทางก่อนออกเดินทางต่อ
//
// ช่วงที่ 1 และ 4 คือสิ่งที่คนมักลืม แล้วผลคือโดรนบินเฉียงจากจุดส่งจุดหนึ่ง
// ไปอีกจุดหนึ่งที่ความสูงต่ำ ๆ ผ่านหลังคาบ้าน ต้นไม้ และสายไฟที่อยู่ระหว่างกัน
//
// ทำไมต้องลอยรอให้นิ่งก่อนปล่อย
// ---------------------------
// โดรนที่เพิ่งหยุดยังไถลต่ออีกหลายเมตร ถ้าปล่อยของทันทีที่ถึง ของจะตกเยื้อง
// จากจุดที่ตั้งใจ ซึ่งในงานส่งของหน้าบ้านแปลว่าตกลงข้างถนนหรือบนหลังคา
import {
  DRONE_DEFAULTS, MAV_CMD, MAV_FRAME_GLOBAL, MAV_FRAME_GLOBAL_RELATIVE_ALT,
} from '../config.js';
import { appendMissionEnding, makeItem } from './missionFormat.js';
import { distanceM, pathLengthM } from './geo.js';

/** ค่าปริยายของงานส่งของ */
export const DELIVERY_DEFAULTS = {
  cruiseAlt: 35,       // ความสูงเดินทางระหว่างจุดส่ง
  dropAlt: 4,          // ความสูงที่ปล่อยของ (จากพื้นตรงจุดนั้น)
  settleSec: 6,        // ลอยรอให้ตำแหน่งนิ่งก่อนปล่อย
  afterSec: 3,         // รอหลังสั่งปล่อย ให้กลไกทำงานจบก่อนไต่ขึ้น
  releaseMode: 'servo',
  servoChannel: 9,     // ช่อง AUX1 บน Pixhawk ส่วนใหญ่ = SERVO9
  servoOpenPwm: 1900,  // PWM ตอนง้างตะขอ/เปิดฝา
  servoShutPwm: 1100,  // PWM ตอนหุบกลับ (ก่อนออกเดินทางต่อ)
  gripperId: 1,
  placeMaxDescentM: 6, // NAV_PAYLOAD_PLACE จะลดระดับลงได้ไม่เกินนี้
  landWaitSec: 10,     // โหมดลงจอด: รอกี่วินาทีก่อนบินขึ้นต่อ
};

/**
 * วิธีปล่อยของ
 *
 * แต่ละวิธีสั่งบอร์ดต่างกันคนละแบบ และต้องการฮาร์ดแวร์ต่างกัน
 * จึงต้องอธิบายให้ครบว่าใช้อันไหนเมื่อไร ไม่ใช่แค่โชว์ชื่อคำสั่ง MAVLink
 */
export const RELEASE_MODES = [
  {
    id: 'servo',
    label: 'เซอร์โวปล่อยของ (DO_SET_SERVO)',
    hint: 'ใช้กับตะขอ/ฝาที่ทำเอง ต่อเข้าช่อง AUX แล้วตั้ง SERVOx_FUNCTION = 0 (RCPassThru ปิด)',
    needsServo: true,
  },
  {
    id: 'gripper',
    label: 'กริปเปอร์ (DO_GRIPPER)',
    hint: 'ใช้เมื่อต่อกริปเปอร์และตั้ง GRIP_ENABLE = 1 ไว้ในบอร์ดแล้ว',
  },
  {
    id: 'place',
    label: 'วางของแตะพื้นเอง (NAV_PAYLOAD_PLACE)',
    hint: 'โดรนลดระดับเองจนตรวจจับว่าของแตะพื้นแล้วปล่อยกริปเปอร์ — แม่นที่สุดเมื่อพื้นไม่ราบเท่ากัน แต่ต้องมีกริปเปอร์',
  },
  {
    id: 'land',
    label: 'ลงจอดที่จุดส่ง แล้วบินขึ้นต่อ',
    hint: 'ไม่ต้องมีกลไกปล่อยของเลย — ลงจอด รอคนหยิบของ แล้วบินขึ้นไปจุดถัดไป ต้องมีพื้นที่ราบพอลงจอด',
  },
  {
    id: 'manual',
    label: 'ลอยรออยู่ ให้คนรับหยิบเอง',
    hint: 'ไม่ส่งคำสั่งปล่อยใด ๆ แค่ลอยนิ่งตามเวลาที่ตั้งไว้ — ต้องมีคนอยู่ที่จุดรับ',
  },
];

/** สร้างจุดส่งใหม่พร้อมค่าปริยาย */
export function makeStop(lat, lng, over = {}) {
  return {
    id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    lat,
    lng,
    label: '',
    note: '',
    dropAlt: DELIVERY_DEFAULTS.dropAlt,
    settleSec: DELIVERY_DEFAULTS.settleSec,
    weightKg: '',
    done: false,
    ...over,
  };
}

/**
 * อ่านตัวเลขจากค่าที่มาจากช่องกรอก
 *
 * ต้องกัน '' กับ null แยกจาก NaN เอง เพราะ Number('') = 0 ซึ่ง "เป็นตัวเลข
 * ที่ใช้ได้" ตามสายตาของ Number.isFinite  ผลคือพอผู้ใช้ลบตัวเลขในช่อง
 * "ความสูงเดินทาง" ทิ้ง ค่าจะกลายเป็น 0 ไม่ใช่ค่าปริยาย แล้วภารกิจที่สร้าง
 * ออกมาสั่งให้โดรนบินที่ระดับพื้นดินระหว่างจุดส่ง — ซึ่งจบด้วยการชน
 *
 * ช่องว่างจึงต้องหมายถึง "ใช้ค่าปริยาย" เสมอ ไม่ใช่ "ศูนย์"
 */
const num = (v, fallback) => {
  if (v === '' || v === null || v === undefined) return fallback;
  if (typeof v === 'string' && v.trim() === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * เรียงลำดับจุดส่งให้ระยะทางรวมสั้นลง (nearest neighbour)
 *
 * ไม่ใช่คำตอบที่ดีที่สุดของปัญหา TSP แต่ทำได้ในพริบตาและดีกว่าลำดับที่ผู้ใช้
 * คลิกไว้เกือบทุกครั้ง  ของจริงที่ต้องการคือ "ไม่บินย้อนไปย้อนมา" ซึ่งอันนี้แก้ได้
 *
 * ไม่แตะลำดับเดิมโดยอัตโนมัติ — ให้ผู้ใช้กดสั่งเอง เพราะบางงานลำดับถูกกำหนด
 * มาจากข้างนอก เช่น ของชิ้นที่ต้องถึงก่อนเวลา หรือของที่วางซ้อนกันในช่องบรรจุ
 *
 * @param {Array} stops   จุดส่ง
 * @param {[number,number]|null} start  จุดเริ่ม (ฐาน) — ถ้าไม่มีใช้จุดแรกในลิสต์
 */
export function optimizeStopOrder(stops, start = null) {
  const list = Array.isArray(stops) ? [...stops] : [];
  if (list.length < 3) return list;

  const out = [];
  let cur = start || [list[0].lat, list[0].lng];
  const left = [...list];

  while (left.length > 0) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < left.length; i += 1) {
      const d = distanceM(cur, [left[i].lat, left[i].lng]);
      if (Number.isFinite(d) && d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const [pick] = left.splice(best, 1);
    out.push(pick);
    cur = [pick.lat, pick.lng];
  }
  return out;
}

/**
 * สร้างรายการภารกิจส่งของ
 *
 * @param {Array} stops  จุดส่ง (ตามลำดับที่จะบิน)
 * @param {object} opts
 * @param {[number,number]|null} opts.home   ตำแหน่ง HOME จริงของโดรน
 * @param {number} opts.homeAlt              ความสูง HOME (AMSL)
 * @param {number} opts.frame                เฟรมความสูงของ waypoint
 * @param {boolean} opts.autoTakeoff         ใส่ NAV_TAKEOFF เป็นรายการแรก
 * @param {number} opts.takeoffAlt           ความสูงตอนบินขึ้น
 * @param {number} opts.cruiseAlt            ความสูงเดินทางระหว่างจุดส่ง
 * @param {number|null} opts.missionSpeed    ความเร็วภารกิจ (ม./วิ)
 * @param {string} opts.releaseMode          วิธีปล่อยของ (ดู RELEASE_MODES)
 * @param {number} opts.servoChannel         ช่องเซอร์โว
 * @param {number} opts.servoOpenPwm         PWM ตอนปล่อย
 * @param {number} opts.servoShutPwm         PWM ตอนหุบกลับ
 * @param {number} opts.gripperId            หมายเลขกริปเปอร์
 * @param {number} opts.placeMaxDescentM     ระยะลดระดับสูงสุดของ PAYLOAD_PLACE
 * @param {number} opts.afterSec             รอหลังปล่อยกี่วินาที
 * @param {number} opts.landWaitSec          โหมดลงจอด: รอกี่วินาทีก่อนขึ้นต่อ
 * @param {string} opts.endAction            'rtl' | 'land' | 'hold' | 'path'
 * @param {Array<[number,number]>} opts.returnPath  เส้นทางกลับฐานที่วาดเอง
 * @param {number} opts.returnAlt            ความสูงขากลับ
 * @param {[number,number]|null} opts.station จุดลงจอดจริง
 * @param {number} opts.stationHoverAlt      ความสูงลอยรอเหนือสถานี
 * @param {number} opts.stationHoverSec      ลอยรอเหนือสถานีกี่วินาที
 * @returns {Array} รายการภารกิจ (index 0 = HOME)
 */
export function buildDeliveryItems(stops, opts = {}) {
  const {
    home = null,
    homeAlt = 0,
    frame = MAV_FRAME_GLOBAL_RELATIVE_ALT,
    autoTakeoff = true,
    takeoffAlt = DRONE_DEFAULTS.takeoffAlt,
    cruiseAlt = DELIVERY_DEFAULTS.cruiseAlt,
    missionSpeed = null,
    releaseMode = DELIVERY_DEFAULTS.releaseMode,
    servoChannel = DELIVERY_DEFAULTS.servoChannel,
    servoOpenPwm = DELIVERY_DEFAULTS.servoOpenPwm,
    servoShutPwm = DELIVERY_DEFAULTS.servoShutPwm,
    gripperId = DELIVERY_DEFAULTS.gripperId,
    placeMaxDescentM = DELIVERY_DEFAULTS.placeMaxDescentM,
    afterSec = DELIVERY_DEFAULTS.afterSec,
    landWaitSec = DELIVERY_DEFAULTS.landWaitSec,
    endAction = 'rtl',
    returnPath = [],
    returnAlt = null,
    station = null,
    stationHoverAlt = null,
    stationHoverSec = 0,
  } = opts;

  const list = (Array.isArray(stops) ? stops : []).filter((s) => s && !s.done);
  const items = [];
  const push = (over) => items.push(makeItem({ seq: items.length, ...over }));

  // HOME อยู่เฟรม GLOBAL เสมอ (AMSL) เหมือนที่ Mission Planner เขียน
  push({
    frame: MAV_FRAME_GLOBAL,
    command: MAV_CMD.NAV_WAYPOINT,
    current: 1,
    lat: home ? home[0] : 0,
    lng: home ? home[1] : 0,
    alt: homeAlt,
  });

  // ไม่มีจุดส่ง = ไม่มีภารกิจ  คืนแค่ HOME ไม่ใส่ TAKEOFF กับ RTL ให้
  // ไม่งั้นจะได้คำสั่งที่ทำให้ใบพัดหมุนขึ้นแล้วลงทันทีโดยไม่ได้ส่งอะไรเลย
  if (list.length === 0) return items;

  const cAlt = Math.max(1, num(cruiseAlt, DELIVERY_DEFAULTS.cruiseAlt));

  if (autoTakeoff) {
    push({
      frame,
      command: MAV_CMD.NAV_TAKEOFF,
      lat: 0,
      lng: 0,
      alt: num(takeoffAlt, DRONE_DEFAULTS.takeoffAlt),
    });
  }

  if (missionSpeed != null && num(missionSpeed, 0) > 0) {
    push({
      frame,
      command: MAV_CMD.DO_CHANGE_SPEED,
      p1: 1,
      p2: num(missionSpeed, 0),
      p3: -1,
      lat: 0,
      lng: 0,
      alt: 0,
    });
  }

  const wait = Math.max(0, num(afterSec, 0));

  list.forEach((stop) => {
    const at = { lat: stop.lat, lng: stop.lng };
    const dropAlt = Math.max(0.5, num(stop.dropAlt, DELIVERY_DEFAULTS.dropAlt));
    const settle = Math.max(0, num(stop.settleSec, DELIVERY_DEFAULTS.settleSec));

    // ---- 1. เข้าใกล้ที่ความสูงเดินทาง ----
    // ต้องมีแยกจากช่วงลดระดับ ไม่งั้นโดรนจะบินเฉียงลงมาจากจุดก่อนหน้า
    // ซึ่งคือการบินต่ำผ่านทุกอย่างที่อยู่ระหว่างสองจุด
    push({ frame, command: MAV_CMD.NAV_WAYPOINT, ...at, alt: cAlt });

    if (releaseMode === 'land') {
      /*
        ลงจอดที่จุดส่งแล้วบินขึ้นต่อ

        ต้องมี NAV_TAKEOFF ตามหลัง LAND ทุกครั้ง ไม่งั้นภารกิจจบอยู่ที่พื้น
        ตรงจุดส่ง แล้วของที่เหลือในลำไม่ได้ไปไหนเลย
      */
      push({ frame, command: MAV_CMD.NAV_LAND, ...at, alt: 0 });
      // NAV_LOITER_TIME หลังแตะพื้นทำหน้าที่เป็น "เวลารอ" ให้คนมาหยิบของ
      const hold = Math.max(0, num(landWaitSec, 0));
      if (hold > 0) {
        push({ frame, command: MAV_CMD.NAV_LOITER_TIME, p1: hold, ...at, alt: 0 });
      }
      push({ frame, command: MAV_CMD.NAV_TAKEOFF, lat: 0, lng: 0, alt: cAlt });
      return;
    }

    if (releaseMode === 'place') {
      /*
        NAV_PAYLOAD_PLACE ทำช่วง 2-3 ให้ในคำสั่งเดียว

        มันลดระดับลงเองจนแรงที่แขวนของหายไป (= ของแตะพื้นแล้ว) จึงไม่ต้องรู้
        ความสูงพื้นตรงจุดนั้นล่วงหน้า  p1 = ระยะลดระดับสูงสุดที่ยอมให้ลอง
        ถ้าลงไปเกินนี้แล้วยังไม่แตะ มันจะยกเลิกและไต่กลับขึ้นมา
      */
      if (settle > 0) {
        push({ frame, command: MAV_CMD.NAV_LOITER_TIME, p1: settle, ...at, alt: cAlt });
      }
      push({
        frame,
        command: MAV_CMD.NAV_PAYLOAD_PLACE,
        p1: Math.max(1, num(placeMaxDescentM, DELIVERY_DEFAULTS.placeMaxDescentM)),
        ...at,
        alt: cAlt,
      });
      push({ frame, command: MAV_CMD.NAV_WAYPOINT, ...at, alt: cAlt });
      return;
    }

    // ---- 2. ลดระดับลงมาที่ความสูงปล่อย แล้วลอยรอให้นิ่ง ----
    if (settle > 0) {
      push({ frame, command: MAV_CMD.NAV_LOITER_TIME, p1: settle, ...at, alt: dropAlt });
    } else {
      push({ frame, command: MAV_CMD.NAV_WAYPOINT, ...at, alt: dropAlt });
    }

    // ---- 3. ปล่อยของ ----
    if (releaseMode === 'servo') {
      push({
        frame,
        command: MAV_CMD.DO_SET_SERVO,
        p1: num(servoChannel, DELIVERY_DEFAULTS.servoChannel),
        p2: num(servoOpenPwm, DELIVERY_DEFAULTS.servoOpenPwm),
        lat: 0,
        lng: 0,
        alt: 0,
      });
    } else if (releaseMode === 'gripper') {
      push({
        frame,
        command: MAV_CMD.DO_GRIPPER,
        p1: num(gripperId, DELIVERY_DEFAULTS.gripperId),
        p2: 0, // 0 = ปล่อย
        lat: 0,
        lng: 0,
        alt: 0,
      });
    }
    // 'manual' ไม่ส่งคำสั่งอะไร — เวลาที่ลอยรอข้างบนคือเวลาให้คนหยิบของ

    // รอให้กลไกทำงานจบก่อนไต่ขึ้น ไม่งั้นโดรนพุ่งขึ้นทั้งที่ของยังค้างตะขอ
    // แล้วของจะแกว่งกระแทกตัวโดรนหรือหลุดกลางอากาศ
    if (wait > 0) {
      push({ frame, command: MAV_CMD.NAV_LOITER_TIME, p1: wait, ...at, alt: dropAlt });
    }

    // หุบตะขอกลับ เตรียมไว้ให้ชิ้นถัดไป และไม่ให้ตะขอค้างเปิดตอนบิน
    if (releaseMode === 'servo') {
      push({
        frame,
        command: MAV_CMD.DO_SET_SERVO,
        p1: num(servoChannel, DELIVERY_DEFAULTS.servoChannel),
        p2: num(servoShutPwm, DELIVERY_DEFAULTS.servoShutPwm),
        lat: 0,
        lng: 0,
        alt: 0,
      });
    }

    // ---- 4. ไต่กลับขึ้นความสูงเดินทางก่อนไปจุดถัดไป ----
    push({ frame, command: MAV_CMD.NAV_WAYPOINT, ...at, alt: cAlt });
  });

  const last = list[list.length - 1];
  appendMissionEnding(items, {
    frame,
    endAction,
    returnPath,
    returnAlt,
    station,
    stationHoverAlt,
    stationHoverSec,
    lastPoint: last ? [last.lat, last.lng] : null,
    lastAlt: cAlt,
  });

  return items;
}

/**
 * ลำดับจุดสำหรับการจำลองการบิน
 *
 * ต่างจาก deliveryRoute() ตรงที่อันนี้มี "ความสูง" กับ "เวลาที่หยุดอยู่กับที่"
 * ติดมาด้วย  deliveryRoute() ให้แค่พิกัดแนวราบ ซึ่งพอเอาไปจำลองแล้วจะเห็น
 * โดรนบินฉิวผ่านทุกจุดส่งไปเฉย ๆ — ไม่เห็นช่วงลดระดับลงไปปล่อยของเลย
 * ทั้งที่ช่วงนั้นคือหัวใจของภารกิจส่งของ และกินเวลามากที่สุดด้วย
 *
 * ลำดับต่อหนึ่งจุดส่งต้องตรงกับ buildDeliveryItems() คือ
 *   เข้าใกล้ที่ความสูงเดินทาง -> ลดระดับ+ลอยรอ+ปล่อย -> ไต่กลับขึ้น
 *
 * @param {Array} stops
 * @param {object} opts  ค่าชุดเดียวกับที่ส่งให้ buildDeliveryItems
 */
export function deliverySimNodes(stops, opts = {}) {
  const list = (Array.isArray(stops) ? stops : []).filter((s) => s && !s.done);
  const cAlt = Math.max(1, num(opts.cruiseAlt, DELIVERY_DEFAULTS.cruiseAlt));
  const mode = opts.releaseMode || DELIVERY_DEFAULTS.releaseMode;
  const after = Math.max(0, num(opts.afterSec, DELIVERY_DEFAULTS.afterSec));

  const out = [];
  list.forEach((st) => {
    const lat = st.lat;
    const lng = st.lng;
    const settle = Math.max(0, num(st.settleSec, DELIVERY_DEFAULTS.settleSec));

    // 1. เข้าใกล้ที่ความสูงเดินทาง
    out.push({ lat, lng, alt: cAlt, phase: 'mission' });

    if (mode === 'land') {
      // ลงจอดที่จุดส่ง รอคนหยิบ แล้วบินขึ้นต่อ
      out.push({ lat, lng, alt: 0, phase: 'land', holdSec: Math.max(0, num(opts.landWaitSec, 0)) });
      out.push({ lat, lng, alt: cAlt, phase: 'takeoff' });
      return;
    }

    if (mode === 'place') {
      // NAV_PAYLOAD_PLACE ลดระดับเองจนของแตะพื้น
      const drop = Math.max(1, num(opts.placeMaxDescentM, DELIVERY_DEFAULTS.placeMaxDescentM));
      if (settle > 0) out.push({ lat, lng, alt: cAlt, phase: 'drop', holdSec: settle });
      out.push({ lat, lng, alt: Math.max(0, cAlt - drop), phase: 'drop' });
      out.push({ lat, lng, alt: cAlt, phase: 'mission' });
      return;
    }

    // 2. ลดระดับลงไปที่ความสูงปล่อยของ แล้วลอยรอ + รอกลไกทำงานจบ
    const dropAlt = Math.max(0.5, num(st.dropAlt, DELIVERY_DEFAULTS.dropAlt));
    out.push({ lat, lng, alt: dropAlt, phase: 'drop', holdSec: settle + after });

    // 3. ไต่กลับขึ้นความสูงเดินทางก่อนไปจุดถัดไป
    out.push({ lat, lng, alt: cAlt, phase: 'mission' });
  });

  return out;
}

/**
 * เส้นทางที่โดรนจะบินจริง เรียงเป็นลิสต์พิกัด
 *
 * ใช้ทั้งวาดเส้นบนแผนที่และคิดระยะทาง/เวลา  ต้องเริ่มจากฐานและจบที่สถานี
 * เพราะขาออกจากฐานไปจุดแรกกับขากลับเข้าสถานีก็กินแบตเท่ากับขาอื่น
 */
export function deliveryRoute(stops, opts = {}) {
  const { home = null, returnPath = [], station = null, endAction = 'rtl' } = opts;
  const list = (Array.isArray(stops) ? stops : []).filter((s) => s && !s.done);

  const route = [];
  if (home) route.push([home[0], home[1]]);
  list.forEach((s) => route.push([s.lat, s.lng]));

  if (endAction === 'path') {
    (Array.isArray(returnPath) ? returnPath : []).forEach((p) => route.push([p[0], p[1]]));
    if (station) route.push([station[0], station[1]]);
  } else if (endAction === 'rtl' && home) {
    route.push([home[0], home[1]]);
  }
  return route;
}

/**
 * สรุปตัวเลขของภารกิจส่งของ
 *
 * ระยะทางคิดจากเส้นทางจริง ไม่ใช่ผลรวมระยะจากฐานไปแต่ละจุด — สองอย่างนี้
 * ต่างกันมากเมื่อจุดส่งหลายจุดอยู่ในละแวกเดียวกัน
 */
export function deliverySummary(stops, opts = {}) {
  const list = (Array.isArray(stops) ? stops : []).filter((s) => s && !s.done);
  const route = deliveryRoute(list, opts);
  const weights = list
    .map((s) => Number(s.weightKg))
    .filter((w) => Number.isFinite(w) && w > 0);

  return {
    stops: list.length,
    delivered: (Array.isArray(stops) ? stops : []).filter((s) => s && s.done).length,
    distance: pathLengthM(route),
    totalWeight: weights.reduce((a, b) => a + b, 0),
    longestLeg: route.length < 2 ? 0 : Math.max(
      ...route.slice(1).map((p, i) => distanceM(route[i], p) || 0)
    ),
    farthest: list.length === 0 || !opts.home ? 0 : Math.max(
      ...list.map((s) => distanceM(opts.home, [s.lat, s.lng]) || 0)
    ),
  };
}

/**
 * ตรวจภารกิจส่งของก่อนอัปโหลด
 *
 * เน้นเรื่องที่ "ผิดแล้วเสียของหรือโดนของหล่นใส่คน" ไม่ใช่แค่ค่าว่างเปล่า
 *
 * @param {Array} stops
 * @param {object} opts  ค่าเดียวกับที่ส่งให้ buildDeliveryItems
 * @param {object} extra
 * @param {number} extra.minAlt      ความสูงต่ำสุดที่ถือว่าปลอดภัย
 * @param {number} extra.maxRangeM   ระยะจากฐานที่ยังคุมได้ (0 = ไม่ตรวจ)
 */
export function checkDelivery(stops, opts = {}, extra = {}) {
  const { minAlt = DRONE_DEFAULTS.minAlt, maxRangeM = 0 } = extra;
  const errors = [];
  const warnings = [];
  const list = (Array.isArray(stops) ? stops : []).filter((s) => s && !s.done);

  if (list.length === 0) {
    errors.push('ยังไม่มีจุดส่ง — คลิกบนแผนที่เพื่อปักจุดที่ต้องไปส่ง');
    return { errors, warnings, ok: false };
  }

  const cAlt = num(opts.cruiseAlt, DELIVERY_DEFAULTS.cruiseAlt);
  const mode = opts.releaseMode || DELIVERY_DEFAULTS.releaseMode;

  list.forEach((s, i) => {
    const name = s.label ? `"${s.label}"` : `จุดที่ ${i + 1}`;
    const dropAlt = num(s.dropAlt, DELIVERY_DEFAULTS.dropAlt);

    /*
      ความสูงปล่อยของต่ำกว่าเกณฑ์ปลอดภัย

      นี่เป็นคำเตือน ไม่ใช่ข้อห้าม เพราะงานส่งของ "ต้อง" ลงต่ำกว่าเกณฑ์ของ
      การบินทั่วไปอยู่แล้ว — ปล่อยของจาก 30 เมตรคือการทิ้งของ ไม่ใช่การส่ง
      แต่ต้องบอกให้รู้ว่าตรงนั้นโดรนเข้าใกล้พื้น รั้ว คน และหมาไปแล้ว
    */
    if (dropAlt < minAlt) {
      warnings.push(`${name}: ปล่อยของที่ ${dropAlt} ม. ซึ่งต่ำกว่าเกณฑ์ปลอดภัย `
        + `${minAlt} ม. — ต้องแน่ใจว่าใต้จุดนั้นโล่งจริงและไม่มีคนยืนอยู่`);
    }
    if (dropAlt > cAlt) {
      errors.push(`${name}: ความสูงปล่อยของ ${dropAlt} ม. สูงกว่าความสูงเดินทาง `
        + `${cAlt} ม. — โดรนจะต้องไต่ขึ้นเพื่อ "ลง" ซึ่งไม่ใช่สิ่งที่ตั้งใจ`);
    }
    if (mode !== 'land' && mode !== 'place' && dropAlt > 12) {
      warnings.push(`${name}: ปล่อยของจาก ${dropAlt} ม. ของจะตกอิสระเกือบ `
        + `${Math.sqrt((2 * dropAlt) / 9.81).toFixed(1)} วินาที — สูงเกินกว่าจะเรียกว่าส่งของ`);
    }
    if (!Number.isFinite(Number(s.lat)) || !Number.isFinite(Number(s.lng))) {
      errors.push(`${name}: พิกัดไม่ถูกต้อง`);
    }
  });

  // จุดส่งสองจุดที่อยู่ใกล้กันมากมักเป็นการคลิกซ้ำโดยไม่ตั้งใจ
  for (let i = 0; i < list.length - 1; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const d = distanceM([list[i].lat, list[i].lng], [list[j].lat, list[j].lng]);
      if (Number.isFinite(d) && d < 3) {
        warnings.push(`จุดที่ ${i + 1} กับจุดที่ ${j + 1} ห่างกันแค่ ${d.toFixed(1)} ม. `
          + '— น่าจะคลิกซ้ำโดยไม่ได้ตั้งใจ');
      }
    }
  }

  if (maxRangeM > 0 && opts.home) {
    list.forEach((s, i) => {
      const d = distanceM(opts.home, [s.lat, s.lng]);
      if (Number.isFinite(d) && d > maxRangeM) {
        warnings.push(`จุดที่ ${i + 1} ห่างจากฐาน ${(d / 1000).toFixed(2)} กม. `
          + `ซึ่งเกิน ${(maxRangeM / 1000).toFixed(1)} กม. — อาจอยู่นอกระยะวิทยุ `
          + 'และมองไม่เห็นตัวโดรน');
      }
    });
  }

  // ฮาร์ดแวร์ที่โหมดปล่อยของนั้นต้องมี
  if (mode === 'place') {
    warnings.push('โหมดวางของแตะพื้นต้องมีกริปเปอร์และตั้ง GRIP_ENABLE = 1 '
      + 'ในบอร์ด ไม่งั้นบอร์ดจะข้ามคำสั่งนี้ไปเฉย ๆ โดยไม่แจ้งอะไร');
  }
  if (mode === 'servo') {
    // ค่าที่ไม่ได้ส่งมาแปลว่า "ใช้ค่าปริยาย" ไม่ใช่ "ผิด" — ถ้าถอยไปเป็น 0
    // ด่านนี้จะขึ้น error ว่า PWM นอกช่วงทั้งที่ผู้ใช้ยังไม่ได้แตะอะไรเลย
    const pwmOpen = num(opts.servoOpenPwm, DELIVERY_DEFAULTS.servoOpenPwm);
    const pwmShut = num(opts.servoShutPwm, DELIVERY_DEFAULTS.servoShutPwm);
    if (pwmOpen < 800 || pwmOpen > 2200 || pwmShut < 800 || pwmShut > 2200) {
      errors.push('ค่า PWM ของเซอร์โวต้องอยู่ระหว่าง 800-2200 ไมโครวินาที');
    }
    if (Math.abs(pwmOpen - pwmShut) < 100) {
      warnings.push('PWM ตอนปล่อยกับตอนหุบต่างกันน้อยกว่า 100 — เซอร์โวอาจขยับ'
        + 'ไม่พอที่จะปล่อยของจริง');
    }
  }
  if (mode === 'land') {
    warnings.push('โหมดลงจอดที่จุดส่งต้องมีพื้นราบพอลงจอดทุกจุด และภารกิจจะใช้'
      + 'เวลามากขึ้นมาก เพราะช่วงลงจอดกับบินขึ้นช้ากว่าการลอยรอหลายเท่า');
  }

  return { errors, warnings, ok: errors.length === 0 };
}

/**
 * ประมาณเวลาที่ใช้ "ที่จุดส่ง" ทั้งหมด (ไม่รวมเวลาบินระหว่างจุด)
 *
 * ส่วนนี้แยกออกมาเพราะมันคือสิ่งที่ทำให้ภารกิจส่งของกินเวลาเกินคาด —
 * สิบจุด จุดละลอยรอ 6 วิ ปล่อย 3 วิ บวกลง-ขึ้นอีก 30 ม. ก็หมดไปหลายนาที
 * ทั้งที่ระยะทางรวมอาจแค่สองกิโลเมตร
 *
 * @param {Array} stops
 * @param {object} opts
 * @param {object} prof  โปรไฟล์ความเร็วจาก flightProfile()
 */
export function deliveryStopTime(stops, opts = {}, prof = {}) {
  const list = (Array.isArray(stops) ? stops : []).filter((s) => s && !s.done);
  const cAlt = Math.max(1, num(opts.cruiseAlt, DELIVERY_DEFAULTS.cruiseAlt));
  const mode = opts.releaseMode || DELIVERY_DEFAULTS.releaseMode;
  const descentSpeed = num(prof.descentSpeed, DRONE_DEFAULTS.descentSpeed);
  const climbSpeed = num(prof.climbSpeed, DRONE_DEFAULTS.climbSpeed);
  const landSpeed = num(prof.landSpeed, DRONE_DEFAULTS.landSpeed);
  const after = Math.max(0, num(opts.afterSec, DELIVERY_DEFAULTS.afterSec));

  let seconds = 0;
  list.forEach((s) => {
    const dropAlt = Math.max(0.5, num(s.dropAlt, DELIVERY_DEFAULTS.dropAlt));
    const settle = Math.max(0, num(s.settleSec, DELIVERY_DEFAULTS.settleSec));

    if (mode === 'land') {
      // ช่วงลงจอดสุดท้ายใช้ LAND_SPEED ซึ่งช้ากว่าการร่วงปกติหลายเท่า
      // นี่คือส่วนที่กินเวลามากที่สุดของโหมดนี้ และเป็นเหตุผลที่ต้องเตือน
      seconds += cAlt / Math.max(0.1, landSpeed);
      seconds += Math.max(0, num(opts.landWaitSec, DELIVERY_DEFAULTS.landWaitSec));
      seconds += cAlt / Math.max(0.1, climbSpeed);
      return;
    }

    if (mode === 'place') {
      seconds += settle;
      // PAYLOAD_PLACE ลดระดับด้วยความเร็วช้าเหมือนตอนลงจอด เพราะต้องตรวจจับ
      // แรงที่เปลี่ยนไป
      const descent = Math.max(1, num(opts.placeMaxDescentM, DELIVERY_DEFAULTS.placeMaxDescentM));
      seconds += descent / Math.max(0.1, landSpeed);
      seconds += descent / Math.max(0.1, climbSpeed);
      return;
    }

    seconds += (cAlt - dropAlt) / Math.max(0.1, descentSpeed);  // ลดระดับลงไปปล่อย
    seconds += settle;
    seconds += after;
    seconds += (cAlt - dropAlt) / Math.max(0.1, climbSpeed);    // ไต่กลับขึ้น
  });

  return seconds;
}
