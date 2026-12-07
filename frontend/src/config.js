// ==========================================
// การตั้งค่ากลางของระบบ (Global configuration)
// ==========================================
//
// ระบบนี้เป็นสถานีควบคุมภาคพื้น (GCS) สำหรับ **โดรน** ที่ใช้เฟิร์มแวร์
// ArduPilot **Copter V4.7.1 OFFICIAL**
//
// ต่างจากเวอร์ชันก่อนหน้าซึ่งเป็นระบบรถ (Rover) ตรงที่ทุกจุดในภารกิจมี
// "ความสูง" เป็นค่าที่มีผลจริง ไม่ใช่ตัวเลขที่เขียนลงไฟล์เฉย ๆ อีกต่อไป

/**
 * 🔑 Google Maps API Key — อ่านจากไฟล์ .env ไม่ฝังไว้ในซอร์ส
 *
 * ทำไมต้องย้ายออกจากไฟล์นี้
 * ------------------------
 * ไฟล์นี้ขึ้น GitHub ไปด้วย ใครเห็น repo ก็เห็นคีย์ แล้วเอาไปใช้ในชื่อโควตา
 * ของเราได้  ตั้งค่าใน `frontend/.env` (ซึ่ง .gitignore กันไว้แล้ว) แทน
 *
 *     VITE_GOOGLE_MAPS_API_KEY=คีย์ของคุณ
 *
 * ไม่ใส่ก็ยังใช้งานได้
 * -----------------
 * เลเยอร์ดาวเทียมเรียก mt1.google.com/vt ซึ่งเป็นปลายทาง tile ภายในของ
 * Google ที่ไม่ตรวจคีย์อยู่แล้ว (ลองลบคีย์ออกแล้วภาพยังขึ้นครบ)  คีย์จึง
 * ถูกส่งไปเฉย ๆ โดยไม่มีผล  ถ้าวันหลังย้ายไปใช้ Google Maps Tiles API
 * ตัวจริงที่บังคับคีย์ ค่านี้จะกลายเป็นค่าที่จำเป็น
 */
export const GOOGLE_MAPS_API_KEY =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_GOOGLE_MAPS_API_KEY) || '';

// ตำแหน่งเริ่มต้นของแผนที่ ก่อนได้พิกัดจากโดรน
// ค่าปริยายคือกลางกรุงเทพฯ  ตั้งเป็นพื้นที่ทำงานของตัวเองได้ใน frontend/.env
//     VITE_DEFAULT_CENTER=13.7563,100.5018
const FALLBACK_CENTER = [13.7563, 100.5018];
export const DEFAULT_CENTER = (() => {
  const raw = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_DEFAULT_CENTER : '';
  const p = String(raw || '').split(',').map((s) => Number(s.trim()));
  const ok = p.length === 2
    && p.every((n) => Number.isFinite(n) && n !== 0)
    && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
  return ok ? p : FALLBACK_CENTER;
})();

// ระหว่าง dev (vite dev server = 5173) backend อยู่คนละพอร์ต
//
// ต้องตรงกับ SERVER_PORT ใน backend/app/config.py — เลขนี้เคยค้างอยู่ที่ 8000
// หลังเซิร์ฟเวอร์ย้ายไป 8001 ทำให้โหมด dev เรียก API ไปที่พอร์ตที่ไม่มีใครฟัง
const IS_DEV = typeof window !== 'undefined' && window.location.port === '5173';
const DEV_BACKEND_PORT =
  Number(
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_BACKEND_PORT) || 8001
  ) || 8001;

export const API_BASE = IS_DEV
  ? `${window.location.protocol}//${window.location.hostname}:${DEV_BACKEND_PORT}`
  : '';

export const WS_BASE = (() => {
  if (typeof window === 'undefined') return '';
  const proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
  return IS_DEV
    ? `${proto}${window.location.hostname}:${DEV_BACKEND_PORT}`
    : `${proto}${window.location.host}`;
})();

// ==========================================
// รูปแบบภารกิจ ให้ตรงกับ Mission Planner
// ==========================================
// Mission Planner เขียน waypoint ปกติด้วย MAV_FRAME_GLOBAL_RELATIVE_ALT (3)
// และเขียน HOME (seq 0) ด้วย MAV_FRAME_GLOBAL (0)
export const MAV_FRAME_GLOBAL = 0;
export const MAV_FRAME_GLOBAL_RELATIVE_ALT = 3;
export const MAV_FRAME_GLOBAL_TERRAIN_ALT = 10;

export const MAV_CMD = {
  NAV_WAYPOINT: 16,
  NAV_LOITER_TIME: 19,
  NAV_RETURN_TO_LAUNCH: 20,
  NAV_LAND: 21,
  NAV_TAKEOFF: 22,
  DO_CHANGE_SPEED: 178,
  DO_SET_CAM_TRIGG_DIST: 206,

  // ---- คำสั่งสำหรับงานส่งของ ----
  //
  // NAV_PAYLOAD_PLACE (94) เป็นคำสั่งของ ArduCopter ที่ทำเพื่องานนี้โดยเฉพาะ
  // โดรนจะค่อย ๆ ลดระดับลงเองจนตรวจจับได้ว่าของแตะพื้น (จากแรงที่หายไป)
  // แล้วปล่อยกริปเปอร์และไต่กลับขึ้นมา  แม่นกว่าการเดาความสูงเองมาก
  // เพราะพื้นแต่ละจุดไม่ได้อยู่ระดับเดียวกัน  p1 = ระยะลดระดับสูงสุด (เมตร)
  NAV_PAYLOAD_PLACE: 94,
  // DO_SET_SERVO (183): p1 = หมายเลขช่องเซอร์โว · p2 = ค่า PWM (ไมโครวินาที)
  // ใช้กับกลไกปล่อยของแบบทำเอง เช่น เซอร์โวง้างตะขอ
  DO_SET_SERVO: 183,
  // DO_GRIPPER (211): p1 = หมายเลขกริปเปอร์ · p2 = 0 ปล่อย / 1 จับ
  // ใช้เมื่อต่อกริปเปอร์ตามมาตรฐานและตั้ง GRIP_ENABLE ไว้แล้ว
  DO_GRIPPER: 211,
};

/**
 * เฟรมความสูงที่เลือกได้ในหน้าวางแผน
 *
 *   relative  นับจากจุดที่ปล่อยโดรน (HOME) — ค่าปริยายและปลอดภัยที่สุด
 *             เป็นแบบเดียวกับที่ Mission Planner ใช้เป็นค่าตั้งต้น
 *   terrain   นับจากผิวดินตามฐานข้อมูลภูมิประเทศ ต้องเปิด TERRAIN_ENABLE
 *             และบอร์ดต้องโหลดข้อมูลภูมิประเทศมาแล้วเท่านั้น
 *   absolute  นับจากระดับน้ำทะเล (AMSL) ใช้เมื่ออ้างอิงกับแผนที่การบิน
 */
export const ALT_FRAMES = [
  {
    id: 'relative',
    value: MAV_FRAME_GLOBAL_RELATIVE_ALT,
    label: 'จากจุดปล่อย (Relative)',
    hint: 'นับความสูงจากจุดที่ปล่อยโดรน — ค่าปริยาย ปลอดภัยที่สุด',
  },
  {
    id: 'terrain',
    value: MAV_FRAME_GLOBAL_TERRAIN_ALT,
    label: 'จากผิวดิน (Terrain)',
    hint: 'บินตามภูมิประเทศ ต้องเปิด TERRAIN_ENABLE และโหลดข้อมูลภูมิประเทศแล้ว',
  },
  {
    id: 'absolute',
    value: MAV_FRAME_GLOBAL,
    label: 'จากระดับน้ำทะเล (AMSL)',
    hint: 'ใช้เมื่ออ้างอิงกับแผนที่การบิน — ต้องรู้ความสูงของพื้นที่จริงก่อน',
  },
];

/** สิ่งที่ให้โดรนทำเมื่อบินครบทุกจุดแล้ว */
export const END_ACTIONS = [
  { id: 'rtl', label: 'กลับจุดปล่อยแล้วลงจอด (RTL)', hint: 'ไต่ขึ้นถึง RTL_ALT ก่อน แล้วบินกลับ HOME และลงจอดเอง' },
  { id: 'land', label: 'ลงจอดที่จุดสุดท้าย (LAND)', hint: 'ลงตรงจุดสุดท้ายของเส้นทาง ต้องแน่ใจว่าพื้นตรงนั้นลงได้' },
  { id: 'hold', label: 'ลอยรออยู่จุดสุดท้าย', hint: 'ไม่ใส่คำสั่งปิดท้าย โดรนจะลอยรอคำสั่งจากผู้ควบคุม' },
  {
    id: 'path',
    label: 'บินกลับตามเส้นทางที่วาด แล้วลงที่สถานี',
    hint: 'RTL บินเส้นตรงกลับ HOME โดยไม่รู้จักสิ่งกีดขวาง — โหมดนี้ให้ลากเส้นทางกลับเองและปักจุดลงจอดจริง',
  },
];

// ขีดจำกัดหน่วยความจำภารกิจของ ArduPilot (รวม HOME)
export const MAX_MISSION_ITEMS = 1312;

// ==========================================
// หน่วยของพารามิเตอร์ ArduCopter
// ==========================================
//
// ArduCopter เก็บพารามิเตอร์การนำทางเป็น **เซนติเมตร** เกือบทั้งหมด
//   WPNAV_SPEED     ความเร็วแนวราบในโหมด AUTO   (cm/s, ปริยาย 1000 = 10 ม./วิ)
//   WPNAV_SPEED_UP  ความเร็วไต่ขึ้น              (cm/s, ปริยาย 250)
//   WPNAV_SPEED_DN  ความเร็วร่วงลง               (cm/s, ปริยาย 150)
//   WPNAV_ACCEL     อัตราเร่งแนวราบ              (cm/s², ปริยาย 250)
//   WPNAV_RADIUS    รัศมีถึงจุด                   (cm, ปริยาย 200 = 2 ม.)
//   RTL_ALT         ความสูงตอนบินกลับฐาน          (cm, ปริยาย 1500 = 15 ม.)
//   LAND_SPEED      ความเร็วช่วงลงจอดสุดท้าย      (cm/s, ปริยาย 50)
//   ANGLE_MAX       มุมเอียงสูงสุด                (centi-degree, ปริยาย 3000 = 30°)
//   FENCE_ALT_MAX   เพดานรั้วอิเล็กทรอนิกส์        (**เมตร** — ตัวนี้ไม่ใช่เซนติเมตร)
//
// จุดที่พลาดกันบ่อยที่สุดคือ WPNAV_RADIUS: ถ้าเขียน "2" ลงไปเพราะคิดว่าเป็นเมตร
// จะได้ 2 เซนติเมตร โดรนไปไม่ถึงจุดสักจุดแล้วค้างลอยอยู่กลางอากาศ
//
// ทั้งหน้าเว็บจึงคุยกันด้วยหน่วย "เมตร / เมตรต่อวินาที" เสมอ แล้วแปลงหน่วย
// ที่ lib/copterParams.js ที่เดียว
export const COPTER_PARAM_UNITS = {
  WPNAV_SPEED: 100,      // cm/s  -> m/s
  WPNAV_SPEED_UP: 100,
  WPNAV_SPEED_DN: 100,
  WPNAV_ACCEL: 100,      // cm/s² -> m/s²
  WPNAV_ACCEL_Z: 100,
  WPNAV_RADIUS: 100,     // cm    -> m
  RTL_ALT: 100,          // cm    -> m
  RTL_ALT_FINAL: 100,
  LAND_SPEED: 100,       // cm/s  -> m/s
  LAND_SPEED_HIGH: 100,
  ANGLE_MAX: 100,        // centi-degree -> degree
  FENCE_ALT_MAX: 1,      // เมตรอยู่แล้ว
  BATT_CAPACITY: 1,      // mAh
  WP_YAW_BEHAVIOR: 1,
};

/**
 * เพดานความสูงตามกฎการบินโดรนของไทย
 *
 * ประกาศ CAAT เรื่องหลักเกณฑ์การบังคับอากาศยานซึ่งไม่มีนักบิน กำหนดห้ามบิน
 * สูงเกิน 90 เมตรจากพื้นดิน  หน้าเว็บเตือนเมื่อเกินค่านี้ แต่ยังอัปโหลดได้
 * ถ้าผู้ใช้ยืนยัน (บางภารกิจมีใบอนุญาตเฉพาะ)
 */
export const MAX_LEGAL_ALT_M = 90;

export const DRONE_DEFAULTS = {
  // ---- ความสูง (เมตร เทียบจุดปล่อย) ----
  takeoffAlt: 10,      // ไต่ขึ้นถึงระดับนี้ก่อนออกเดินทางไปจุดแรก
  cruiseAlt: 30,       // ความสูงของ waypoint ทุกจุด
  minAlt: 3,           // ต่ำกว่านี้ถือว่าอันตราย (ใกล้พื้น/ต้นไม้/สายไฟ)
  altFrame: 'relative',
  endAction: 'rtl',
  autoTakeoff: true,

  // ---- เส้นทางกลับฐาน (โหมด endAction = 'path') ----
  // ขากลับตั้งสูงกว่าขาไปเป็นค่าปริยาย เพราะตอนกลับไม่ต้องเก็บข้อมูลอะไรแล้ว
  // ยิ่งสูงยิ่งพ้นสิ่งกีดขวาง และช่วยแยกชั้นกับขาไปถ้าเส้นทางทับกัน
  returnAlt: 45,
  // ลอยนิ่งเหนือสถานีก่อนเริ่มลง — ให้ตัวคุมตำแหน่งหยุดการไถลก่อน
  // ไม่งั้นโดรนเริ่มลงทั้งที่ยังเลื่อน แล้วลงเยื้องแท่นจอดไปหลายเมตร
  stationHoverAlt: 12,
  stationHoverSec: 5,

  // ---- ขนาดตัวโดรน ----
  // รัศมีจากกลางลำถึงปลายใบพัด — ใช้ตรวจว่าเส้นทางเฉียดสิ่งกีดขวางไหม
  // ค่าปริยายเท่ากับโดรนสี่ใบพัดฐานล้อ (wheelbase) ~450 มม. พร้อมใบพัด 10 นิ้ว
  frameRadius: 0.45,

  // ---- ความเร็ว (ม./วิ) ค่าสำรองเมื่อยังอ่านจากบอร์ดไม่ได้ ----
  cruiseSpeed: 5.0,
  climbSpeed: 2.5,
  descentSpeed: 1.5,
  landSpeed: 0.5,

  // ---- รัศมีถึงจุด (เมตร) ค่าสำรองเมื่อยังอ่าน WPNAV_RADIUS ไม่ได้ ----
  fallbackWpRadius: 2.0,
  // ไม่เขียนพารามิเตอร์ลงบอร์ดโดยอัตโนมัติ — ต้องติ๊กเปิดเองเท่านั้น
  writeWpRadius: false,

  // ---- ระยะเผื่อรอบสิ่งกีดขวาง (เมตร) ----
  // สิ่งกีดขวางที่วาดในระบบนี้คือ "เขตห้ามบิน" ในแนวราบ เช่น เสาส่งไฟฟ้า
  // ต้นไม้สูง อาคาร ซึ่งต้องอ้อมจริง ๆ ไม่ใช่บินข้าม
  obstacleClearance: 3.0,

  // ---- ตัวลดจำนวนจุด ----
  simplifyTolerance: 0.5,   // ความคลาดเคลื่อนสูงสุดตอนลดจุด (เมตร)
  minLegLength: 6.0,        // ขาที่สั้นกว่านี้และแทบไม่เลี้ยวจะถูกตัดทิ้ง (เมตร)

  // ---- แบตเตอรี่ ----
  flightTimeMin: 20,        // เวลาบินที่แบตหนึ่งก้อนทำได้จริง (นาที)
  reservePercent: 25,       // กันไว้เป็นสำรอง ไม่วางแผนใช้จนหมดก้อน
};

/**
 * ค่าเริ่มต้นสำหรับงานสำรวจ/ถ่ายภาพทางอากาศ
 *
 * ระยะห่างแนวบินของโดรนไม่ได้มาจาก "ความกว้างหน้าตัด" เหมือนรถตัดหญ้า
 * แต่มาจากมุมรับภาพของกล้องคูณความสูงบิน แล้วหักส่วนที่ต้องซ้อนกัน
 * (overlap) เพื่อให้ซอฟต์แวร์ต่อภาพทำงานได้ — lib/survey.js คำนวณให้
 */
export const CAMERA_PRESETS = [
  { id: 'air2s', label: 'DJI Air 2S / Phantom 4 Pro (1 นิ้ว)', sensorW: 13.2, sensorH: 8.8, focal: 8.8, imageW: 5472, imageH: 3648 },
  { id: 'mini', label: 'DJI Mini 3 / 4 Pro (1/1.3 นิ้ว)', sensorW: 9.7, sensorH: 7.3, focal: 6.7, imageW: 4032, imageH: 3024 },
  { id: 'gopro', label: 'GoPro / กล้องแอ็คชัน (1/2.3 นิ้ว)', sensorW: 6.17, sensorH: 4.55, focal: 3.0, imageW: 4000, imageH: 3000 },
  { id: 'a6000', label: 'Sony a6000 + เลนส์ 16 มม. (APS-C)', sensorW: 23.5, sensorH: 15.6, focal: 16, imageW: 6000, imageH: 4000 },
  { id: 'custom', label: 'กำหนดขนาดเซนเซอร์เอง', sensorW: 13.2, sensorH: 8.8, focal: 8.8, imageW: 5472, imageH: 3648 },
];

export const SURVEY_DEFAULTS = {
  cameraId: 'air2s',
  frontOverlap: 80,      // ซ้อนหน้า-หลัง (%) — งานต่อภาพต้องการ 75-85%
  sideOverlap: 70,       // ซ้อนข้าง (%) — เป็นตัวคุมระยะห่างแนวบิน
  triggerDistance: true, // ใส่คำสั่ง DO_SET_CAM_TRIGG_DIST ให้กล้องถ่ายเองตามระยะ
};
